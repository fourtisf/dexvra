"use strict";
/**
 * Token metadata from DexScreener (keyless, ~300 req/min).
 *
 * The tokens endpoint returns pairs on EVERY chain that has a token at that
 * address. Fourtis announced a phantom +100% pump by pricing a Robinhood
 * token off a same-address pair on another chain (gotcha #15), so a pair is
 * only accepted when its BASE token is the address we asked about, and an
 * explicit chain filters by chainId.
 */
const config = require("../config");
const { normalizeAddress } = require("./chain");

const TIMEOUT_MS = 8000;

async function getJson(url, fetchImpl = fetch) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  try {
    const res = await fetchImpl(url, { signal: ctrl.signal, headers: { accept: "application/json" } });
    if (!res.ok) {
      const e = new Error(`DexScreener HTTP ${res.status}`);
      e.status = res.status;
      throw e;
    }
    return await res.json();
  } finally {
    clearTimeout(t);
  }
}

/**
 * Best pair for `address` (optionally on `chain`) → token metadata, or null
 * when DexScreener has no pair for it. Throws only on transport errors so the
 * caller can tell "not found" from "could not ask".
 */
async function lookupToken(address, { chain = null, fetchImpl } = {}) {
  const addr = String(address || "").trim();
  if (!addr) return null;
  const data = await getJson(
    `${config.dexscreenerBase}/latest/dex/tokens/${encodeURIComponent(addr)}`,
    fetchImpl
  );
  const pairs = Array.isArray(data && data.pairs) ? data.pairs : [];
  const want = (c) => normalizeAddress(c, addr);
  const matching = pairs.filter((p) => {
    const base = p && p.baseToken && p.baseToken.address;
    if (!base || normalizeAddress(p.chainId, base) !== want(p.chainId)) return false;
    return !chain || String(p.chainId).toLowerCase() === String(chain).toLowerCase();
  });
  if (!matching.length) return null;
  matching.sort((a, b) => (Number(b.liquidity && b.liquidity.usd) || 0) - (Number(a.liquidity && a.liquidity.usd) || 0));
  const best = matching[0];
  return {
    chain: String(best.chainId).toLowerCase(),
    address: best.baseToken.address,
    name: String(best.baseToken.name || ""),
    symbol: String(best.baseToken.symbol || ""),
    logoUrl: String((best.info && best.info.imageUrl) || ""),
    pairUrl: String(best.url || ""),
    priceUsd: Number(best.priceUsd) || 0,
    marketCap: Number(best.marketCap || best.fdv) || 0,
    liquidityUsd: Number(best.liquidity && best.liquidity.usd) || 0,
    // Other chains the same address trades on — the bot asks when > 1.
    chains: [...new Set(matching.map((p) => String(p.chainId).toLowerCase()))],
  };
}

/**
 * Seed candidates for a fresh round: DexScreener's most-boosted tokens
 * (FourVote seeded its top gainers). Returns [{chain, address}] — each one
 * still goes through lookupToken() so only tokens that really trade land
 * on the board.
 */
async function topBoostedTokens({ limit = 10, fetchImpl } = {}) {
  const data = await getJson(`${config.dexscreenerBase}/token-boosts/top/v1`, fetchImpl);
  const rows = Array.isArray(data) ? data : [];
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    const chain = String((r && r.chainId) || "").toLowerCase();
    const address = String((r && r.tokenAddress) || "");
    if (!chain || !address) continue;
    const k = `${chain}:${normalizeAddress(chain, address)}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push({ chain, address });
    if (out.length >= limit) break;
  }
  return out;
}

module.exports = { lookupToken, topBoostedTokens };
