"use strict";
/**
 * Address shapes and the token key.
 *
 * EVM hex is case-insensitive → lower-cased in the key.
 * Base58 (Solana, Tron) is case-SIGNIFICANT → kept verbatim. Fourtis lost
 * every GeckoTerminal lookup for TRON/Solana tokens by lower-casing them.
 */
const EVM_RE = /^0x[a-fA-F0-9]{40}$/;
const SOLANA_RE = /^[1-9A-HJ-NP-Za-km-z]{32,44}$/;
const TRON_RE = /^T[1-9A-HJ-NP-Za-km-z]{33}$/;
const TON_RE = /^(EQ|UQ)[A-Za-z0-9_-]{46}$/;
const SUI_RE = /^0x[a-fA-F0-9]{64}::[A-Za-z0-9_]+::[A-Za-z0-9_]+$/;

const EVM_CHAINS = new Set([
  "ethereum", "bsc", "base", "arbitrum", "polygon", "avalanche", "optimism",
  "linea", "blast", "scroll", "zksync", "mantle", "sonic", "abstract", "unichain",
  "monad", "hyperevm", "berachain", "cronos", "fantom", "pulsechain", "robinhood",
]);

/** The shape family of a pasted string, or null when it is not an address. */
function addressFamily(raw) {
  const s = String(raw || "").trim();
  if (EVM_RE.test(s)) return "evm";
  if (SUI_RE.test(s)) return "sui";
  if (TRON_RE.test(s)) return "tron";
  if (TON_RE.test(s)) return "ton";
  if (SOLANA_RE.test(s)) return "solana";
  return null;
}

function isEvmChain(chain) {
  return EVM_CHAINS.has(String(chain || "").toLowerCase());
}

function normalizeAddress(chain, address) {
  const a = String(address || "").trim();
  return isEvmChain(chain) || EVM_RE.test(a) ? a.toLowerCase() : a;
}

function tokenKey(chain, address) {
  return `${String(chain).toLowerCase()}:${normalizeAddress(chain, address)}`;
}

/** First address-looking word in a message (for "paste the CA" flows). */
function findAddress(text) {
  for (const w of String(text || "").split(/\s+/)) {
    const clean = w.replace(/^[^\w]+|[^\w:]+$/g, "");
    if (addressFamily(clean)) return clean;
  }
  return null;
}

module.exports = { addressFamily, isEvmChain, normalizeAddress, tokenKey, findAddress };
