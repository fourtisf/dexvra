"use strict";
/**
 * Buy Votes (FourVote's buyVotes.creditVotesAndAnnounce), the database side.
 *
 *   createInvoice → one temp wallet, exact amount, 30-min quote
 *   checkInvoice  → balance ≥ amount ? claim pending→paid : still waiting
 *   credit        → claim paid→credited, $inc the token, trending check
 *
 * Both claims are conditional updates, so the "Confirm Payment" poll and
 * the background watcher can race on one invoice and the votes still land
 * exactly once. A late payment (after the 30-min quote, within 24h) is
 * still credited: the buyer paid.
 */
const { Token, Config, Invoice } = require("../models");
const { DEFAULT_PRICING } = require("../models/Config");
const defaultWallets = require("../lib/wallets");
const { claimTrending } = require("./trending");

const PACKAGE_SIZES = [100, 300, 500, 1000];
const QUOTE_MS = 30 * 60 * 1000;
const WATCH_MS = 24 * 3600 * 1000;

function packagePrice(cfg, chain, size) {
  const table = (cfg && cfg.votePackagePricing) || DEFAULT_PRICING;
  const row = table[chain] || DEFAULT_PRICING[chain] || {};
  const v = Number(row[size] ?? row[String(size)]);
  return Number.isFinite(v) && v > 0 ? v : 0;
}

async function createInvoice({ token, buyer, size, wallets = defaultWallets }) {
  const cfg = await Config.get();
  const amount = packagePrice(cfg, token.chain, size);
  if (!amount) throw new Error("package not priced");
  const w = await wallets.createWallet(token.chain);
  return Invoice.create({
    tokenId: token._id,
    tokenKey: token.tokenKey,
    symbol: token.symbol,
    groupId: token.groupId,
    buyerId: String(buyer.id),
    buyerUsername: buyer.username || "",
    buyerFirstName: buyer.first_name || "",
    packageSize: size,
    chain: token.chain,
    amount,
    amountBase: wallets.toBase(amount, token.chain).toString(),
    address: w.address,
    encKey: w.encKey,
    expiresAt: new Date(Date.now() + QUOTE_MS),
  });
}

/**
 * Add the package to the token. Exactly once per invoice.
 * @returns {Promise<null|{token, trending}>}
 */
async function creditInvoice(invoiceId) {
  const inv = await Invoice.findOneAndUpdate(
    { _id: invoiceId, status: "paid" },
    { $set: { status: "credited", creditedAt: new Date() } },
    { new: true }
  ).lean();
  if (!inv) return null;
  const token = await Token.findOneAndUpdate(
    { _id: inv.tokenId },
    { $inc: { totalVotes: inv.packageSize, periodVotes: inv.packageSize }, $set: { lastVoteAt: new Date() } },
    { new: true }
  ).lean();
  if (!token) return { invoice: inv, token: null, trending: null };
  const trending = await claimTrending(token._id);
  return { invoice: inv, token: trending ? trending.token : token, trending };
}

/** Free package for an operator: no wallet, credited at once. */
async function grantFree({ token, buyer, size }) {
  const inv = await Invoice.create({
    tokenId: token._id,
    tokenKey: token.tokenKey,
    symbol: token.symbol,
    groupId: token.groupId,
    buyerId: String(buyer.id),
    buyerUsername: buyer.username || "",
    buyerFirstName: buyer.first_name || "",
    packageSize: size,
    chain: token.chain,
    amount: 0,
    amountBase: "0",
    address: `free:${token._id}:${Date.now()}:${Math.random().toString(36).slice(2)}`,
    encKey: "-",
    status: "paid",
    paidAt: new Date(),
    free: true,
    expiresAt: new Date(),
  });
  return creditInvoice(inv._id);
}

/**
 * Look at one invoice's wallet.
 * @returns {Promise<{state:"paid"|"waiting"|"underpaid"|"done"|"expired"|"error", received?:string, credit?:object}>}
 */
async function checkInvoice(invoiceId, { wallets = defaultWallets } = {}) {
  const inv = await Invoice.findById(invoiceId).lean();
  if (!inv) return { state: "error" };
  if (inv.status === "credited") return { state: "done" };
  if (inv.status === "expired") return { state: "expired" };
  if (inv.status === "paid") return { state: "paid", credit: await creditInvoice(inv._id) };
  let bal;
  try {
    bal = await wallets.getBalance(inv.chain, inv.address);
  } catch (e) {
    return { state: "error", error: e.message };
  }
  if (bal >= BigInt(inv.amountBase)) {
    const won = await Invoice.findOneAndUpdate(
      { _id: inv._id, status: "pending" },
      { $set: { status: "paid", paidAt: new Date(), receivedBase: bal.toString() } }
    );
    if (!won) return checkInvoice(invoiceId, { wallets });
    return { state: "paid", received: bal.toString(), credit: await creditInvoice(inv._id) };
  }
  if (Date.now() - new Date(inv.createdAt).getTime() > WATCH_MS) {
    await Invoice.updateOne({ _id: inv._id, status: "pending" }, { $set: { status: "expired", receivedBase: bal.toString() } });
    return { state: "expired", received: bal.toString() };
  }
  return { state: bal > 0n ? "underpaid" : "waiting", received: bal.toString() };
}

/** Pending invoices the watcher should look at. */
function watchList(limit = 50) {
  return Invoice.find({ status: { $in: ["pending", "paid"] }, createdAt: { $gte: new Date(Date.now() - WATCH_MS - 60000) } })
    .sort({ createdAt: 1 })
    .limit(limit)
    .lean();
}

/** Sweep a credited invoice to the treasury; records the outcome. */
async function sweepInvoice(invoiceId, { wallets = defaultWallets } = {}) {
  const inv = await Invoice.findById(invoiceId).lean();
  if (!inv || inv.free || inv.sweptAt || !["paid", "credited"].includes(inv.status)) return null;
  try {
    const tx = await wallets.sweep(inv.chain, inv.encKey);
    await Invoice.updateOne({ _id: inv._id }, { $set: { sweptAt: new Date(), sweepTx: String(tx), sweepError: "" } });
    return { ok: true, tx };
  } catch (e) {
    await Invoice.updateOne({ _id: inv._id }, { $set: { sweepError: String(e.message).slice(0, 300) } });
    return { ok: false, error: e.message };
  }
}

module.exports = {
  PACKAGE_SIZES,
  QUOTE_MS,
  packagePrice,
  createInvoice,
  creditInvoice,
  grantFree,
  checkInvoice,
  watchList,
  sweepInvoice,
};
