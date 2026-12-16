"use strict";
const { Token } = require("../models");
const { lookupToken } = require("../lib/dexscreener");
const { tokenKey, addressFamily } = require("../lib/chain");

class ActivationError extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/**
 * Activate (or re-activate) voting for a token in a group. The token must
 * trade on DexScreener: that is where its name, logo and chain come from,
 * and it keeps typo'd / dead addresses off the board.
 */
async function activate({ address, chain = null, groupId, groupTitle = "", groupUsername = "", activatedBy = "", lookup = lookupToken }) {
  if (!addressFamily(address)) throw new ActivationError("BAD_ADDRESS", "That does not look like a contract address.");
  let meta;
  try {
    meta = await lookup(address, { chain });
  } catch (e) {
    throw new ActivationError("LOOKUP_FAILED", "Could not reach DexScreener right now, try again in a minute.");
  }
  if (!meta) {
    throw new ActivationError(
      "NOT_TRADING",
      chain ? `No DexScreener pair found for this address on ${chain}.` : "No DexScreener pair found for this address."
    );
  }
  const key = tokenKey(meta.chain, meta.address);
  // FourVote seeds a NEW group's doc with the votes the token already has
  // in its highest-vote group (the doc of a re-activation keeps its own).
  const seedFrom = await Token.findOne({ tokenKey: key }).sort({ totalVotes: -1 }).select("totalVotes periodVotes").lean();
  const doc = await Token.findOneAndUpdate(
    { groupId: String(groupId), tokenKey: key },
    {
      $set: {
        chain: meta.chain,
        tokenAddress: meta.address,
        name: meta.name,
        // Some launchpads store "$WIF" as the symbol; every renderer adds its own "$".
        symbol: String(meta.symbol || "").replace(/^\$+/, ""),
        logoUrl: meta.logoUrl,
        pairUrl: meta.pairUrl,
        groupTitle,
        groupUsername,
        active: true,
        paused: false,
      },
      $setOnInsert: {
        activatedBy: String(activatedBy),
        activatedAt: new Date(),
        totalVotes: (seedFrom && seedFrom.totalVotes) || 0,
        periodVotes: (seedFrom && seedFrom.periodVotes) || 0,
      },
    },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
  return { token: doc, meta };
}

async function deactivate(tokenId) {
  return Token.findOneAndUpdate({ _id: tokenId }, { $set: { active: false } }, { new: true }).lean();
}

function activeInGroup(groupId) {
  return Token.find({ groupId: String(groupId), active: true }).sort({ activatedAt: 1 }).lean();
}

module.exports = { activate, deactivate, activeInGroup, ActivationError };
