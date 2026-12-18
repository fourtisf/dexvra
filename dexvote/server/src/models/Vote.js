"use strict";
/** Append-only vote log. Feeds the 24h trending list, reports and the audit. */
const mongoose = require("mongoose");

const voteSchema = new mongoose.Schema(
  {
    tokenId: { type: mongoose.Schema.Types.ObjectId, required: true },
    tokenKey: { type: String, required: true },
    symbol: { type: String, default: "" },
    groupId: { type: String, default: "" },
    userId: { type: String, required: true, index: true },
    username: { type: String, default: "" },
    firstName: { type: String, default: "" },
    // button = group banner, miniapp = Telegram Mini App, web = browser login,
    // auto = the voter's own auto vote (services/autoVote.js), once per round
    source: { type: String, enum: ["button", "miniapp", "web", "auto"], required: true },
  },
  { timestamps: { createdAt: true, updatedAt: false } }
);

voteSchema.index({ createdAt: 1 }, { expireAfterSeconds: 30 * 86400 });
voteSchema.index({ tokenKey: 1, createdAt: -1 });

module.exports = mongoose.models.Vote || mongoose.model("Vote", voteSchema);
