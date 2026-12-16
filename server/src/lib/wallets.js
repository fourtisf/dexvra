"use strict";
/**
 * Temporary payment wallets for Buy Votes.
 *
 *   ethereum · bsc · base · monad · robinhood → one EVM wallet (ethers)
 *   solana                                    → one Keypair (@solana/web3.js)
 *   tron                                      → one TronWeb account
 * The same chains FourVote's Buy Votes collects on.
 *
 * The private key is encrypted at rest with AES-256-GCM (WALLET_ENC_KEY).
 * It never goes to a log or a chat. Funds are swept ONLY to the treasury
 * address from the environment — there is no code path that pays out
 * anywhere else (Fourtis lost 4.97 SOL to an edited payout constant).
 */
const crypto = require("crypto");
const config = require("../config");

const EVM = { ethereum: "ETH", bsc: "BNB", base: "ETH", monad: "MON", robinhood: "ETH" };
const SUPPORTED = { ...EVM, solana: "SOL", tron: "TRX" };
const DECIMALS = (chain) => (chain === "solana" ? 9 : chain === "tron" ? 6 : 18);
// A TRX transfer from a fresh account burns bandwidth (~0.27 TRX); keep 2 TRX back like Fourtis.
const TRON_FEE_SUN = 2000000n;

const isEvm = (chain) => Object.prototype.hasOwnProperty.call(EVM, chain);
const nativeLabel = (chain) => SUPPORTED[chain] || String(chain || "").toUpperCase();

function encKey() {
  const k = config.walletEncKey;
  if (!/^[0-9a-fA-F]{64}$/.test(k)) throw new Error("WALLET_ENC_KEY must be 64 hex characters");
  return Buffer.from(k, "hex");
}

function encrypt(plain) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", encKey(), iv);
  const body = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
  return [iv, c.getAuthTag(), body].map((b) => b.toString("base64")).join(".");
}

function decrypt(blob) {
  const [iv, tag, body] = String(blob).split(".").map((s) => Buffer.from(s, "base64"));
  const d = crypto.createDecipheriv("aes-256-gcm", encKey(), iv);
  d.setAuthTag(tag);
  return Buffer.concat([d.update(body), d.final()]).toString("utf8");
}

function treasuryFor(chain) {
  if (isEvm(chain)) return config.treasury.evm;
  if (chain === "solana") return config.treasury.solana;
  if (chain === "tron") return config.treasury.tron;
  return "";
}

/** Why this chain cannot sell votes right now, or "" when it can. */
function unavailableReason(chain) {
  if (!SUPPORTED[chain]) return "chain";
  if (!treasuryFor(chain)) return "treasury";
  try {
    encKey();
  } catch (_) {
    return "key";
  }
  return "";
}

/** "0.015" → 15000000000000000n (no float math). */
function toBase(amount, chain) {
  const d = DECIMALS(chain);
  const [i, f = ""] = String(amount).split(".");
  return BigInt(i || "0") * 10n ** BigInt(d) + BigInt((f + "0".repeat(d)).slice(0, d) || "0");
}

function fromBase(base, chain) {
  const d = DECIMALS(chain);
  const b = BigInt(base);
  const i = b / 10n ** BigInt(d);
  const f = (b % 10n ** BigInt(d)).toString().padStart(d, "0").replace(/0+$/, "");
  return f ? `${i}.${f}` : `${i}`;
}

async function createWallet(chain) {
  if (isEvm(chain)) {
    const { Wallet } = require("ethers");
    const w = Wallet.createRandom();
    return { address: w.address, encKey: encrypt(w.privateKey) };
  }
  if (chain === "solana") {
    const { Keypair } = require("@solana/web3.js");
    const kp = Keypair.generate();
    return { address: kp.publicKey.toBase58(), encKey: encrypt(Buffer.from(kp.secretKey).toString("base64")) };
  }
  if (chain === "tron") {
    const { TronWeb } = require("tronweb");
    const acct = await TronWeb.createAccount();
    return { address: acct.address.base58, encKey: encrypt(acct.privateKey) };
  }
  throw new Error(`unsupported chain ${chain}`);
}

/** TronGrid HTTP API (POST /wallet/...), endpoints tried in order. */
async function tronCall(pathName, body) {
  let last;
  for (const base of config.rpc.tron) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(`${base.replace(/\/+$/, "")}${pathName}`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify(body),
        signal: ctrl.signal,
      });
      if (!res.ok) throw new Error(`TronGrid HTTP ${res.status}`);
      return await res.json();
    } catch (e) {
      last = e;
    } finally {
      clearTimeout(t);
    }
  }
  throw last || new Error("no Tron endpoint");
}

async function rpcCall(urls, method, params) {
  let last;
  for (const url of urls) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 10000);
    try {
      const res = await fetch(url, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
        signal: ctrl.signal,
      });
      const j = await res.json();
      if (j.error) throw new Error(j.error.message || JSON.stringify(j.error));
      return j.result;
    } catch (e) {
      last = e;
    } finally {
      clearTimeout(t);
    }
  }
  // An unreadable balance is UNKNOWN, never zero.
  throw last || new Error("no RPC endpoint");
}

/** Native balance in base units (BigInt). Throws when no endpoint answers. */
async function getBalance(chain, address) {
  if (isEvm(chain)) return BigInt(await rpcCall(config.rpc[chain], "eth_getBalance", [address, "latest"]));
  if (chain === "solana") {
    const r = await rpcCall(config.rpc.solana, "getBalance", [address, { commitment: "confirmed" }]);
    return BigInt((r && r.value) || 0);
  }
  if (chain === "tron") {
    // An account never funded answers {} — that is a real zero.
    const acct = await tronCall("/wallet/getaccount", { address, visible: true });
    return BigInt((acct && acct.balance) || 0);
  }
  throw new Error(`unsupported chain ${chain}`);
}

/** Move everything (minus the fee) to the treasury. Returns the tx hash. */
async function sweep(chain, encKeyBlob) {
  const to = treasuryFor(chain);
  if (!to) throw new Error(`no treasury for ${chain}`);
  if (isEvm(chain)) {
    const { Wallet, JsonRpcProvider } = require("ethers");
    const provider = new JsonRpcProvider(config.rpc[chain][0]);
    const wallet = new Wallet(decrypt(encKeyBlob), provider);
    const [bal, fee] = await Promise.all([provider.getBalance(wallet.address), provider.getFeeData()]);
    const gasPrice = fee.gasPrice || fee.maxFeePerGas;
    const cost = 21000n * gasPrice;
    if (bal <= cost) throw new Error("balance below the gas cost");
    const tx = await wallet.sendTransaction({ to, value: bal - cost, gasLimit: 21000n, gasPrice });
    return tx.hash;
  }
  if (chain === "solana") {
    const { Connection, Keypair, PublicKey, SystemProgram, Transaction, sendAndConfirmTransaction } = require("@solana/web3.js");
    const conn = new Connection(config.rpc.solana[0], "confirmed");
    const kp = Keypair.fromSecretKey(Buffer.from(decrypt(encKeyBlob), "base64"));
    const bal = await conn.getBalance(kp.publicKey);
    const FEE = 5000;
    if (bal <= FEE) throw new Error("balance below the fee");
    const tx = new Transaction().add(
      SystemProgram.transfer({ fromPubkey: kp.publicKey, toPubkey: new PublicKey(to), lamports: bal - FEE })
    );
    return sendAndConfirmTransaction(conn, tx, [kp]);
  }
  if (chain === "tron") {
    const { TronWeb } = require("tronweb");
    const tw = new TronWeb({ fullHost: config.rpc.tron[0], privateKey: decrypt(encKeyBlob) });
    const from = tw.defaultAddress.base58;
    const bal = BigInt(await tw.trx.getBalance(from));
    if (bal <= TRON_FEE_SUN) throw new Error("balance below the fee");
    const r = await tw.trx.sendTransaction(to, Number(bal - TRON_FEE_SUN));
    if (!r || !r.result) throw new Error(`tron send refused: ${JSON.stringify(r && (r.code || r.message || r))}`);
    return r.txid || (r.transaction && r.transaction.txID) || "";
  }
  throw new Error(`unsupported chain ${chain}`);
}

module.exports = {
  SUPPORTED,
  isEvm,
  nativeLabel,
  encrypt,
  decrypt,
  treasuryFor,
  unavailableReason,
  toBase,
  fromBase,
  createWallet,
  getBalance,
  sweep,
};
