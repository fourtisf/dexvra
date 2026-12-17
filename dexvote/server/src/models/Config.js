"use strict";
/** Singleton runtime settings (FourVoteConfig), editable by an operator. */
const mongoose = require("mongoose");

// Native-coin price per vote package, per chain. Same defaults as FourVote.
const DEFAULT_PRICING = {
  solana: { 100: 0.2, 300: 0.6, 500: 1, 1000: 2 },
  bsc: { 100: 0.075, 300: 0.225, 500: 0.375, 1000: 0.75 },
  ethereum: { 100: 0.015, 300: 0.045, 500: 0.075, 1000: 0.15 },
  base: { 100: 0.015, 300: 0.045, 500: 0.075, 1000: 0.15 },
  monad: { 100: 0.015, 300: 0.045, 500: 0.075, 1000: 0.15 },
  robinhood: { 100: 0.015, 300: 0.045, 500: 0.075, 1000: 0.15 },
  tron: { 100: 212.5, 300: 637.5, 500: 1062.5, 1000: 2125 },
};

const configSchema = new mongoose.Schema(
  {
    _id: { type: String, default: "dexvote" },
    brandName: { type: String, default: "DexVote" },
    // Footer line on activation / reminder banners (e.g. "@dexvote").
    brandHandle: { type: String, default: "" },
    cooldownSeconds: { type: Number, default: 60, min: 5, max: 86400 },
    // A round: every count resets when it ends. Default 2 days (48h).
    periodDays: { type: Number, default: 2, min: 1, max: 90 },
    periodStartedAt: { type: Date, default: Date.now },
    roundNumber: { type: Number, default: 1 },
    // Tokens seeded onto a fresh round from DexScreener's top boosts. 0 = off.
    seedLimit: { type: Number, default: 10, min: 0, max: 50 },
    // "N more votes to break into DexRank" = the Top N.
    topRankThreshold: { type: Number, default: 10, min: 1, max: 100 },
    // Anti-abuse: max votes one user may cast per minute across all tokens.
    maxVotesPerMinute: { type: Number, default: 20, min: 1, max: 600 },
    // Trending: every N votes the token trends for H hours.
    trendingThreshold: { type: Number, default: 1000, min: 0 },
    trendingDurationHours: { type: Number, default: 24, min: 1, max: 168 },
    // Repost the activation banner after N idle minutes; remind after M.
    heartbeatEnabled: { type: Boolean, default: true },
    heartbeatMinutes: { type: Number, default: 5, min: 1, max: 1440 },
    reminderEnabled: { type: Boolean, default: true },
    reminderMinutes: { type: Number, default: 60, min: 1, max: 10080 },
    // Name of the custom-emoji pack last imported into the emoji slots.
    emojiPack: { type: String, default: "" },
    // Post the ACTIVATED video as the activation banner (off = the banner photo).
    activationVideoEnabled: { type: Boolean, default: true },
    // Admin-edited message templates: key → { text, entities } exactly as the
    // operator sent them (premium emoji and formatting kept).
    textTemplates: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    // Emoji slots (vote, rank, total, cooldown, trending, gem, timer):
    // slot → { char, id } — id = premium custom_emoji_id, optional.
    emojis: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    // Every emoji of the imported pack: plain char → custom_emoji_id. Lets any
    // emoji the pack has (in text and as a button icon) be premium, not only slots.
    packIds: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    // The pack's number badges 1–20 by value (premiumEmoji.numberIdsOf).
    // No default: absent = never read (ensurePackIds reads the pack once); {} = read, the pack has none.
    numberIds: { type: mongoose.Schema.Types.Mixed },
    // DexRank position labels 1..20: n → { char, id }.
    rankEmojis: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    // Chain label: chain → { char, id } (replaces the [chain] tag).
    chainEmojis: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    // The 🔥 DexTrending button target. Empty = trending channel / website.
    trendingUrl: { type: String, default: "" },
    // Banner overlay layout (1280×640 canvas).
    bannerLayout: { type: mongoose.Schema.Types.Mixed, default: () => ({}) },
    votePackagePricing: { type: mongoose.Schema.Types.Mixed, default: () => DEFAULT_PRICING },
    // Pinned messages edited in place.
    channelBoardMessageId: { type: Number, default: 0 },
    reportsSummaryMessageId: { type: Number, default: 0 },
  },
  { minimize: false }
);

configSchema.statics.get = async function () {
  return this.findOneAndUpdate(
    { _id: "dexvote" },
    { $setOnInsert: { _id: "dexvote" } },
    { upsert: true, new: true, setDefaultsOnInsert: true }
  ).lean();
};

const Config = mongoose.models.Config || mongoose.model("Config", configSchema);
module.exports = Config;
module.exports.DEFAULT_PRICING = DEFAULT_PRICING;
