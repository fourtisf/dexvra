"use strict";
/**
 * Auto vote — RETIRED (2026-12-18, services/autoVote.js).
 *
 * It was a real account's own standing vote: an admin turned it on in
 * @dexvraadminbot and DexVote cast THAT admin's vote once per round. It was
 * replaced by the system switch (services/systemAuto.js, models/SystemAuto.js),
 * which casts no vote at all.
 *
 * The model stays so the documents of that time can be read and turned off
 * (autoVote.retireAll at start). Nothing creates one any more.
 */
const mongoose = require("mongoose");

const autoVoteSchema = new mongoose.Schema(
  {
    _id: { type: String }, // the voter's id: a Telegram id, or em_… for an email account
    mode: { type: String, enum: ["token", "rotate"], default: "token" },
    tokenKey: { type: String, default: "", index: true },
    symbol: { type: String, default: "" },
    username: { type: String, default: "" },
    firstName: { type: String, default: "" },
    enabled: { type: Boolean, default: true, index: true },
    byAdmin: { type: Boolean, default: false },
    lastRound: { type: Number, default: 0 },
    lastVotedAt: { type: Date, default: null },
    lastError: { type: String, default: "" },
  },
  { timestamps: true }
);
autoVoteSchema.index({ enabled: 1, lastRound: 1 });

module.exports = mongoose.models.AutoVote || mongoose.model("AutoVote", autoVoteSchema);
