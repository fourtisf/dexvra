"use strict";
/**
 * Auto vote: a real account's OWN standing vote (services/autoVote.js).
 *
 * ADMINS ONLY (2026-12-18): a Dexvra admin turns it on from @dexvraadminbot
 * (byAdmin). The person turns it on for one token; once per round DexVote casts THAT
 * person's vote for them, through the same castVote() as every other vote
 * (ban, rate limit, cooldown). One document per voter, so one account can
 * never have more than one auto vote, and it is never a vote nobody gave.
 */
const mongoose = require("mongoose");

const autoVoteSchema = new mongoose.Schema(
  {
    _id: { type: String }, // the voter's id: a Telegram id, or em_… for an email account
    // "token": one fixed token (tokenKey). "rotate" (the admin bot's ON, 2026-12-18): no token is
    // picked by the admin; each round the vote goes to a board token drawn at random, weighted by
    // √(real votes this round + 1) (services/autoVote.js rotateOrder). tokenKey/symbol hold the LAST pick.
    mode: { type: String, enum: ["token", "rotate"], default: "token" },
    tokenKey: { type: String, default: "", index: true },
    symbol: { type: String, default: "" },
    username: { type: String, default: "" },
    firstName: { type: String, default: "" },
    enabled: { type: Boolean, default: true, index: true },
    // Turned on by a Dexvra admin from @dexvraadminbot (POST /internal/autovote).
    // Only these are cast: auto vote is admins-only since 2026-12-18.
    byAdmin: { type: Boolean, default: false },
    // The last round this voter's auto vote was CLAIMED for (the atomic claim:
    // `lastRound != n` → n). 0 = never.
    lastRound: { type: Number, default: 0 },
    lastVotedAt: { type: Date, default: null },
    // Why the last attempt did not count (token gone, paused, banned), for the owner and the admin.
    lastError: { type: String, default: "" },
  },
  { timestamps: true }
);
autoVoteSchema.index({ enabled: 1, lastRound: 1 });

module.exports = mongoose.models.AutoVote || mongoose.model("AutoVote", autoVoteSchema);
