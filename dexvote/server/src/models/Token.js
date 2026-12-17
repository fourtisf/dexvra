"use strict";
/**
 * A token activated in ONE Telegram group (FourVote's FourVoteToken). The
 * same token may run in several groups; every public ranking groups by
 * `tokenKey` and sums. Tokens seeded at a round boundary live under
 * groupId SEED_GROUP_ID: votable on the website, no Telegram group.
 */
const mongoose = require("mongoose");

const SEED_GROUP_ID = "dexvote-global";

const tokenSchema = new mongoose.Schema(
  {
    // `chain:address` — EVM addresses lower-cased, base58 kept as-is
    // (base58 is case-SIGNIFICANT; lower-casing it destroys it).
    tokenKey: { type: String, required: true, index: true },
    chain: { type: String, required: true },
    tokenAddress: { type: String, required: true },
    name: { type: String, default: "" },
    symbol: { type: String, default: "" },
    logoUrl: { type: String, default: "" },
    pairUrl: { type: String, default: "" },

    groupId: { type: String, required: true, index: true },
    groupTitle: { type: String, default: "" },
    groupUsername: { type: String, default: "" },

    totalVotes: { type: Number, default: 0 },
    // Kept equal to totalVotes within a round (both reset at rollover);
    // stays for API compatibility.
    periodVotes: { type: Number, default: 0 },

    // The pinned activation banner in the group; its caption is edited
    // after every vote (FourVote's activationPin).
    cardMessageId: { type: Number, default: 0 },
    cardRefreshedAt: { type: Date, default: null },
    lastVoteAt: { type: Date, default: null },
    // Heartbeat / reminder bookkeeping.
    lastHeartbeatAt: { type: Date, default: null },
    lastReminderAt: { type: Date, default: null },

    // Trending: highest multiple of Config.trendingThreshold claimed, and
    // the end of the current trending window.
    lastTrendingThreshold: { type: Number, default: 0 },
    trendingUntil: { type: Date, default: null },

    activatedBy: { type: String, default: "" },
    activatedAt: { type: Date, default: Date.now },
    active: { type: Boolean, default: true, index: true },
    paused: { type: Boolean, default: false },
  },
  { timestamps: true }
);

tokenSchema.index({ groupId: 1, tokenKey: 1 }, { unique: true });
tokenSchema.index({ active: 1, totalVotes: -1 });
tokenSchema.index({ active: 1, lastVoteAt: -1 });

/** True when groupId is a real Telegram chat we can post in. */
function isTelegramGroup(groupId) {
  return /^-?\d+$/.test(String(groupId || ""));
}

// Any write that can change the board tells the website at once (GET /api/live).
require("../services/live").watchSchema(tokenSchema);

const Token = mongoose.models.Token || mongoose.model("Token", tokenSchema);
module.exports = Token;
module.exports.SEED_GROUP_ID = SEED_GROUP_ID;
module.exports.isTelegramGroup = isTelegramGroup;
