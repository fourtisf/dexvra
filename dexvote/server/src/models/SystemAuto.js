"use strict";
/**
 * System auto: the ONE switch and what the system is doing now
 * (services/systemAuto.js). A singleton, `_id: "system"`.
 *
 * It is a SYSTEM, not anybody's account (operator, 2026-12-18: "auto vote is a
 * system not about the admin"): an admin flips it in @dexvraadminbot and it runs
 * by itself, boosting token scores (models/SystemPoint.js keeps the operators' record).
 */
const mongoose = require("mongoose");

const systemAutoSchema = new mongoose.Schema(
  {
    _id: { type: String, default: "system" },
    enabled: { type: Boolean, default: false },
    // The token the system is on now, and for how many more minutes.
    focusKey: { type: String, default: "" },
    focusSymbol: { type: String, default: "" },
    focusLeft: { type: Number, default: 0 },
    // The round the focus belongs to: a new round starts a new stint.
    round: { type: Number, default: 0 },
    // The last minute a point was added. The atomic claim on this field is what
    // makes it ONE point a minute, however many timers or processes run.
    lastTickAt: { type: Date, default: null },
    // When the next boost is due (a random 100–300 s after the last one). The atomic
    // claim on this field is what makes it ONE boost per gap, however many timers run.
    nextAt: { type: Date, default: null },
    // The last summary posted to the auto channel (one an hour while it is on).
    lastReportAt: { type: Date, default: null },
    // Who flipped the switch last, for the ops channel only. It belongs to nobody.
    switchedBy: { type: String, default: "" },
    switchedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

module.exports = mongoose.models.SystemAuto || mongoose.model("SystemAuto", systemAutoSchema);
