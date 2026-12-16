"use strict";
/**
 * One document per (voter, token). SHARED by the bot and the API, so the
 * group button, the Mini App and the website enforce ONE window.
 * (FourVote kept the API's cooldown in a process Map: a separate window
 * from the bot's Redis one, and forgotten on every restart.)
 *
 * The TTL index only garbage-collects; Mongo's reaper runs ~every 60s, so
 * `expiresAt` is always compared explicitly — never trust "doc exists".
 */
const mongoose = require("mongoose");

const cooldownSchema = new mongoose.Schema({
  _id: { type: String }, // `${userId}|${tokenKey}`
  expiresAt: { type: Date, required: true },
});
cooldownSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

module.exports = mongoose.models.Cooldown || mongoose.model("Cooldown", cooldownSchema);
