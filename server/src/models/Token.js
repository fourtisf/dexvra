"use strict";
/**
 * A token activated in ONE Telegram group. The same token may run in
 * several groups; every public ranking groups by `tokenKey` and sums.
 */
const mongoose = require("mongoose");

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
    periodVotes: { type: Number, default: 0 },

    // The pinned live card in the group, edited in place.
    cardMessageId: { type: Number, default: 0 },
    cardRefreshedAt: { type: Date, default: null },
    lastVoteAt: { type: Date, default: null },
    // Highest milestone (multiple of Config.milestoneEvery) announced.
    lastMilestone: { type: Number, default: 0 },

    activatedBy: { type: String, default: "" },
    activatedAt: { type: Date, default: Date.now },
    active: { type: Boolean, default: true, index: true },
    paused: { type: Boolean, default: false },
  },
  { timestamps: true }
);

tokenSchema.index({ groupId: 1, tokenKey: 1 }, { unique: true });
tokenSchema.index({ active: 1, totalVotes: -1 });
tokenSchema.index({ active: 1, periodVotes: -1 });
tokenSchema.index({ active: 1, lastVoteAt: -1 });

module.exports = mongoose.models.Token || mongoose.model("Token", tokenSchema);
