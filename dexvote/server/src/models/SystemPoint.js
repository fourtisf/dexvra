"use strict";
/**
 * What system auto (services/systemAuto.js) added to one token in one round:
 * `_id` is `<round>|<tokenKey>`. The boost itself is written into the token's
 * score (Token.totalVotes / periodVotes); this is the operators' record of how
 * much of a score came from the boost (the admin panel, the hourly summary).
 * `merged` is how much of `count` is already inside the score: points kept
 * apart before 2026-12-18 are added in once by systemAuto.mergeLegacy.
 *
 * Keyed by round, so a new round starts at zero without a reset to forget.
 */
const mongoose = require("mongoose");

const systemPointSchema = new mongoose.Schema(
  {
    _id: { type: String },
    round: { type: Number, required: true, index: true },
    tokenKey: { type: String, required: true },
    symbol: { type: String, default: "" },
    count: { type: Number, default: 0 },
    // How much of `count` is already inside the token's score (services/systemAuto.mergeLegacy).
    merged: { type: Number, default: 0 },
  },
  { timestamps: true }
);

module.exports = mongoose.models.SystemPoint || mongoose.model("SystemPoint", systemPointSchema);
