"use strict";
/** Singleton runtime settings, editable from the bot by an operator. */
const mongoose = require("mongoose");

const configSchema = new mongoose.Schema({
  _id: { type: String, default: "dexvote" },
  brandName: { type: String, default: "DexVote" },
  cooldownSeconds: { type: Number, default: 60, min: 5, max: 86400 },
  // A round. 0 = no rounds (all-time only).
  periodDays: { type: Number, default: 2, min: 0, max: 90 },
  periodStartedAt: { type: Date, default: Date.now },
  roundNumber: { type: Number, default: 1 },
  // Announce every N votes on a token (group + channel). 0 = off.
  milestoneEvery: { type: Number, default: 100, min: 0 },
  // "N more votes to enter the Top X" hint on the card.
  topRankThreshold: { type: Number, default: 10, min: 1, max: 100 },
  // Max votes one user may cast per minute across ALL tokens.
  maxVotesPerMinute: { type: Number, default: 20, min: 1, max: 600 },
  // Pinned Top-N message in the announce channel, edited in place.
  channelBoardMessageId: { type: Number, default: 0 },
});

configSchema.statics.get = async function () {
  return this.findOneAndUpdate(
    { _id: "dexvote" },
    { $setOnInsert: { _id: "dexvote" } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
};

module.exports = mongoose.models.Config || mongoose.model("Config", configSchema);
