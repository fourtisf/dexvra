"use strict";
/**
 * System points: what system auto (services/systemAuto.js) has added to one
 * token in one round. `_id` is `<round>|<tokenKey>`.
 *
 * ITS OWN COLLECTION, ON PURPOSE. A system point is not a vote, and the way that
 * stays true is that it is never written where votes are: not on a Token
 * (totalVotes / periodVotes), not in the Vote log. So DexRank's order, the
 * trending threshold, a token's standing and the archived round results cannot
 * count one even by accident: none of them reads this collection.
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
  },
  { timestamps: true }
);

module.exports = mongoose.models.SystemPoint || mongoose.model("SystemPoint", systemPointSchema);
