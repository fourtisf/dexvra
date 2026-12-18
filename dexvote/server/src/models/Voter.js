"use strict";
const mongoose = require("mongoose");

const voterSchema = new mongoose.Schema(
  {
    userId: { type: String, required: true, unique: true },
    username: { type: String, default: "" },
    firstName: { type: String, default: "" },
    totalVotesGiven: { type: Number, default: 0 },
    lastVoteAt: { type: Date, default: null },
    banned: { type: Boolean, default: false },
    bannedReason: { type: String, default: "" },
  },
  { timestamps: true }
);

module.exports = mongoose.models.Voter || mongoose.model("Voter", voterSchema);
