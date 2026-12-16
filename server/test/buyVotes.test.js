process.env.WALLET_ENC_KEY = "ab".repeat(32);
const { connectTestDb, closeTestDb, fakeLookup } = require("./helpers");
const { Token, Config, Invoice } = require("../src/models");
const { activate } = require("../src/services/tokenService");
const buy = require("../src/services/buyService");
const wallets = require("../src/lib/wallets");

const CA = "0x" + "4".repeat(40);
const lookup = fakeLookup({ [CA]: { chain: "bsc", address: CA, name: "Four", symbol: "FOUR", logoUrl: "", pairUrl: "" } });
const buyer = { id: 42, username: "dev", first_name: "Dev" };

/** A chain whose balances we control. */
function fakeWallets() {
  const balances = new Map();
  let n = 0;
  return {
    balances,
    swept: [],
    createWallet: () => ({ address: `0xfake${++n}`, encKey: "enc" }),
    toBase: wallets.toBase,
    fromBase: wallets.fromBase,
    getBalance: async (chain, addr) => balances.get(addr) || 0n,
    async sweep(chain, enc) {
      this.swept.push(enc);
      return "0xtx";
    },
  };
}

beforeAll(() => connectTestDb("buy"));
afterAll(closeTestDb);
beforeEach(async () => {
  await Promise.all([Token, Config, Invoice].map((m) => m.deleteMany({})));
});

test("base-unit conversion never uses floats", () => {
  expect(wallets.toBase("0.075", "bsc")).toBe(75000000000000000n);
  expect(wallets.toBase(0.2, "solana")).toBe(200000000n);
  expect(wallets.fromBase(75000000000000000n, "bsc")).toBe("0.075");
  expect(wallets.fromBase("1500000000", "solana")).toBe("1.5");
});

test("private keys are encrypted at rest and round-trip", () => {
  const blob = wallets.encrypt("secret-key");
  expect(blob).not.toContain("secret-key");
  expect(wallets.decrypt(blob)).toBe("secret-key");
  expect(wallets.encrypt("secret-key")).not.toBe(blob); // fresh IV every time
  const parts = blob.split(".");
  parts[2] = Buffer.from("tampered").toString("base64");
  expect(() => wallets.decrypt(parts.join("."))).toThrow();
});

test("FourVote's chains and package prices are the defaults", async () => {
  const cfg = await Config.get();
  expect([100, 300, 500, 1000].map((s) => buy.packagePrice(cfg, "solana", s))).toEqual([0.2, 0.6, 1, 2]);
  expect(buy.packagePrice(cfg, "bsc", 1000)).toBe(0.75);
  expect(buy.packagePrice(cfg, "ethereum", 100)).toBe(0.015);
  expect([100, 300, 500, 1000].map((s) => buy.packagePrice(cfg, "tron", s))).toEqual([212.5, 637.5, 1062.5, 2125]);
  for (const c of ["base", "monad", "robinhood"]) expect(buy.packagePrice(cfg, c, 1000)).toBe(0.15);
  expect(Object.keys(wallets.SUPPORTED).sort()).toEqual(["base", "bsc", "ethereum", "monad", "robinhood", "solana", "tron"]);
  expect([wallets.nativeLabel("tron"), wallets.nativeLabel("monad"), wallets.nativeLabel("robinhood")]).toEqual(["TRX", "MON", "ETH"]);
});

test("Tron amounts use 6 decimals (sun) and a Tron wallet is created with an encrypted key", async () => {
  expect(wallets.toBase("212.5", "tron")).toBe(212500000n);
  expect(wallets.fromBase(2125000000n, "tron")).toBe("2125");
  const w = await wallets.createWallet("tron");
  expect(w.address).toMatch(/^T[1-9A-HJ-NP-Za-km-z]{33}$/);
  expect(wallets.decrypt(w.encKey)).toMatch(/^[0-9a-f]{64}$/i);
  const m = await wallets.createWallet("monad");
  expect(m.address).toMatch(/^0x[0-9a-fA-F]{40}$/);
});

test("an invoice is credited exactly once, even when the poll and the watcher race", async () => {
  const w = fakeWallets();
  const { token } = await activate({ address: CA, groupId: "-1", lookup });
  const inv = await buy.createInvoice({ token, buyer, size: 300, wallets: w });
  expect(inv.amountBase).toBe(wallets.toBase(0.225, "bsc").toString());
  expect((await buy.checkInvoice(inv._id, { wallets: w })).state).toBe("waiting");
  w.balances.set(inv.address, 1n);
  expect((await buy.checkInvoice(inv._id, { wallets: w })).state).toBe("underpaid");
  w.balances.set(inv.address, BigInt(inv.amountBase));
  const results = await Promise.all([1, 2, 3].map(() => buy.checkInvoice(inv._id, { wallets: w })));
  const credited = results.filter((r) => r.credit && r.credit.token);
  expect(credited).toHaveLength(1);
  expect((await Token.findById(token._id)).totalVotes).toBe(300);
  expect((await buy.checkInvoice(inv._id, { wallets: w })).state).toBe("done");
});

test("a paid package that crosses the threshold triggers trending", async () => {
  const w = fakeWallets();
  const { token } = await activate({ address: CA, groupId: "-1", lookup });
  await Token.updateOne({ _id: token._id }, { $set: { totalVotes: 800 } });
  const inv = await buy.createInvoice({ token, buyer, size: 300, wallets: w });
  w.balances.set(inv.address, BigInt(inv.amountBase));
  const r = await buy.checkInvoice(inv._id, { wallets: w });
  expect(r.credit.token.totalVotes).toBe(1100);
  expect(r.credit.trending).toMatchObject({ threshold: 1000 });
});

test("an unreadable balance is an error, never 'unpaid'", async () => {
  const w = fakeWallets();
  w.getBalance = async () => {
    throw new Error("rpc down");
  };
  const { token } = await activate({ address: CA, groupId: "-1", lookup });
  const inv = await buy.createInvoice({ token, buyer, size: 100, wallets: w });
  expect((await buy.checkInvoice(inv._id, { wallets: w })).state).toBe("error");
  expect((await Invoice.findById(inv._id)).status).toBe("pending");
});

test("sweep records its tx once; free operator packages are never swept", async () => {
  const w = fakeWallets();
  const { token } = await activate({ address: CA, groupId: "-1", lookup });
  const inv = await buy.createInvoice({ token, buyer, size: 100, wallets: w });
  w.balances.set(inv.address, BigInt(inv.amountBase));
  await buy.checkInvoice(inv._id, { wallets: w });
  expect(await buy.sweepInvoice(inv._id, { wallets: w })).toMatchObject({ ok: true, tx: "0xtx" });
  expect(await buy.sweepInvoice(inv._id, { wallets: w })).toBeNull();
  const free = await buy.grantFree({ token, buyer, size: 500 });
  expect(free.token.totalVotes).toBe(600);
  expect(await buy.sweepInvoice(free.invoice._id, { wallets: w })).toBeNull();
  expect(w.swept).toHaveLength(1);
});
