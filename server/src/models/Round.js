"use strict";
/** Archive of a finished round: who won. Written once at rollover. */
const mongoose = require("mongoose");

const roundSchema = new mongoose.Schema({
  number: { type: Number, required: true, unique: true },
  startedAt: Date,
  endedAt: Date,
  // Set by the bot once the results are posted (claim: exactly once).
  announcedAt: { type: Date, default: null },
  // Telegram groups that were running when the round ended.
  groups: { type: [String], default: [] },
  top: [
    {
      tokenKey: String,
      chain: String,
      tokenAddress: String,
      symbol: String,
      name: String,
      logoUrl: String,
      votes: Number,
    },
  ],
});

module.exports = mongoose.models.Round || mongoose.model("Round", roundSchema);
