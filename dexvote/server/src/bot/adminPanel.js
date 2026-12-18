"use strict";
/**
 * /dvsettings — the operator panel (FourVote's /fvsettings), in DM with
 * @dexvrabot, for ADMIN_IDS only.
 *
 *   🪙 Tokens · 🎬 Banners & Media · ✨ Look & Wording
 *   ⏱ Behaviour & Timing · 💰 Buy Votes Pricing · 🛡 Moderation & Stats
 *
 * Inputs (a template, an emoji, a number, a photo) are awaited per
 * OPERATOR, in a PRIVATE chat, for 10 minutes — never "the next message
 * anyone sends anywhere" (Fourtis lost a template to a link pasted in a
 * project group that way). Every consumed input is logged and echoed back.
 */
const fs = require("fs");
const config = require("../config");
const { Token, Voter, Vote, Config, Invoice, AutoVote } = require("../models");
const autoVote = require("../services/autoVote");
const { SEED_GROUP_ID, isTelegramGroup } = require("../models/Token");
const { rankRows } = require("../services/leaderboard");
const { rolloverIfExpired, roundEndsAt } = require("../services/rounds");
const { activate, ActivationError } = require("../services/tokenService");
const { PACKAGE_SIZES, packagePrice } = require("../services/buyService");
const { findAddress, addressFamily } = require("../lib/chain");
const wallets = require("../lib/wallets");
const banner = require("./banner");
const tpl = require("./templates");
const render = require("./render");
const { packName, importPack } = require("./premiumEmoji");

const STEP_TTL_MS = 10 * 60 * 1000;
const KIND_LABEL = { activation: "🎬 Activation", vote: "🎉 Vote", reminder: "🕐 Reminder", trending: "🔥 Trending" };
const PRICE_CHAINS = Object.keys(wallets.SUPPORTED);

// Sample data for previews and test banners.
const SAMPLE_TOKEN = {
  _id: "000000000000000000000000",
  tokenKey: "sample:dex",
  symbol: "DEX",
  name: "Dex Sample",
  chain: "solana",
  tokenAddress: "So11111111111111111111111111111111111111112",
  pairUrl: "https://dexscreener.com/solana/so11111111111111111111111111111111111111112",
  logoUrl: "",
  totalVotes: 1234,
  groupUsername: "dexvote",
};
const SAMPLE_STANDING = { totalVotes: 1234, rank: 7, toTop: 56, topN: 10 };
const SAMPLE_TOP = [
  { symbol: "AAA", chain: "solana", totalVotes: 5210, pairUrl: "" },
  { symbol: "BBB", chain: "bsc", totalVotes: 4100, pairUrl: "" },
  { symbol: "CCC", chain: "base", totalVotes: 3020, pairUrl: "" },
];

/** Numbers editable from ⏱ Behaviour & Timing. */
const NUMBERS = {
  cooldownSeconds: { label: "⏱ Cooldown", unit: "s", min: 5, max: 86400 },
  reminderMinutes: { label: "🕐 Reminder Interval", unit: "m", min: 1, max: 10080 },
  periodDays: { label: "📅 Period", unit: "d", min: 1, max: 90 },
  trendingThreshold: { label: "🔥 Trending every", unit: " votes", min: 0, max: 1e9 },
  trendingDurationHours: { label: "🔥 Trending for", unit: "h", min: 1, max: 168 },
  seedLimit: { label: "🌱 Seeded tokens per round", unit: "", min: 0, max: 50 },
  maxVotesPerMinute: { label: "🚦 Max votes / user / minute", unit: "", min: 1, max: 600 },
  topRankThreshold: { label: "🏆 \"Break into DexRank\" = Top", unit: "", min: 1, max: 100 },
};
const NUM_KEYS = Object.keys(NUMBERS);

const LAYOUT_STEPS = {
  logoSize: [10, "🔍 Logo size"],
  logoX: [20, "↔️ Logo X"],
  logoY: [20, "↕️ Logo Y"],
  tickerSize: [10, "💲 Ticker size"],
  tickerX: [20, "↔️ Ticker X"],
  tickerY: [10, "↕️ Ticker Y"],
};
const LAYOUT_KEYS = Object.keys(LAYOUT_STEPS);

const btn = (text, data) => ({ text, callback_data: data });
const back = (to = "dv_adm") => [btn("⬅️ Back", to)];
const onOff = (v) => (v !== false ? "🟢 ON" : "🔴 OFF");

function registerAdminPanel(bot, { poster, jobs, isOperator, log = console }) {
  const steps = new Map(); // userId → { step, data, chatId, expiresAt }

  const isDm = (ctx) => ctx.chat && ctx.chat.type === "private";
  const gate = (fn) => async (ctx) => {
    if (!isOperator(ctx) || !isDm(ctx)) {
      if (ctx.callbackQuery) return ctx.answerCbQuery("Operators only.", { show_alert: true }).catch(() => {});
      return undefined;
    }
    if (ctx.callbackQuery) await ctx.answerCbQuery().catch(() => {});
    return fn(ctx);
  };
  const html = (ctx, text, kb) =>
    ctx.reply(text, { parse_mode: "HTML", link_preview_options: { is_disabled: true }, ...(kb ? { reply_markup: { inline_keyboard: kb } } : {}) });
  /** Edit the menu in place when tapped from a menu, else send it. */
  const show = async (ctx, text, kb) => {
    const extra = { parse_mode: "HTML", link_preview_options: { is_disabled: true }, reply_markup: { inline_keyboard: kb } };
    if (ctx.callbackQuery && ctx.callbackQuery.message && ctx.callbackQuery.message.text) {
      const ok = await ctx.editMessageText(text, extra).then(() => true).catch((e) => /not modified/i.test(String(e.description || e.message)));
      if (ok) return undefined;
    }
    return ctx.reply(text, extra);
  };
  function ask(ctx, step, prompt, data = {}) {
    steps.set(String(ctx.from.id), { step, data, chatId: ctx.chat.id, expiresAt: Date.now() + STEP_TTL_MS });
    return html(ctx, `${prompt}\n\n<i>Send /cancel to stop.</i>`);
  }
  // Config.get() first: the singleton may not exist yet, and updateOne does not create it.
  const setCfg = async (patch) => {
    await Config.get();
    return Config.updateOne({ _id: "dexvote" }, patch);
  };

  // ── root ────────────────────────────────────────────────────────────────
  async function root(ctx) {
    const cfg = await Config.get();
    const [tokens, groups] = await Promise.all([
      Token.countDocuments({ active: true }),
      Token.distinct("groupId", { active: true }).then((g) => g.filter(isTelegramGroup).length),
    ]);
    const ends = roundEndsAt(cfg);
    const text = [
      "🗳 <b>DexVote Settings</b>",
      "",
      `Active tokens: <b>${tokens}</b> in <b>${groups}</b> group(s)`,
      `Round ${cfg.roundNumber} · resets ${ends ? render.fmtDateUtc(ends) : "—"}`,
      `Cooldown ${cfg.cooldownSeconds}s · trending every ${render.fmt(cfg.trendingThreshold)} votes for ${cfg.trendingDurationHours}h`,
    ].join("\n");
    return show(ctx, text, [
      [btn("🪙 Tokens", "dv_grp_tokens")],
      [btn("🎬 Banners & Media", "dv_grp_banners")],
      [btn("✨ Look & Wording", "dv_grp_look")],
      [btn("⏱ Behaviour & Timing", "dv_grp_behaviour")],
      [btn("💰 Buy Votes Pricing", "dv_pricing")],
      [btn("🛡 Moderation & Stats", "dv_grp_mod")],
    ]);
  }

  // ── 🪙 Tokens ───────────────────────────────────────────────────────────
  const tokensMenu = (ctx) =>
    show(ctx, "🪙 <b>Tokens</b>", [
      [btn("🆕 Add Token Manually", "dv_tok_add")],
      [btn("📝 Edit Token Votes", "dv_tok_edit")],
      [btn("📋 List All Tokens", "dv_tok_list")],
      [btn("♻️ Reset Token Votes", "dv_tok_reset")],
      [btn("⏸ Pause / ▶️ Resume Token", "dv_tok_pause")],
      [btn("🗑 Delete Token", "dv_tok_delete")],
      [btn("⏪ Reset Period (all tokens)", "dv_tok_period")],
      [btn("▶️ Unpause All Tokens", "dv_tok_unpause_all")],
      back(),
    ]);

  async function listTokens(ctx) {
    const docs = await Token.find({ active: true }).sort({ totalVotes: -1 }).limit(60).lean();
    if (!docs.length) return show(ctx, "📋 <b>All Tokens</b>\n\n<i>No active tokens.</i>", [back("dv_grp_tokens")]);
    const lines = docs.map((t, i) => {
      const where = t.groupId === SEED_GROUP_ID ? "🌱 seeded" : `👥 ${render.esc(t.groupTitle || t.groupId)}`;
      return `${i + 1}. <b>${render.sym(t)}</b> <code>[${render.esc(t.chain)}]</code> — ${render.fmt(t.totalVotes)}${t.paused ? " ⏸" : ""}\n   ${where} · <code>${render.esc(t.tokenAddress)}</code>`;
    });
    return show(ctx, `📋 <b>All Tokens</b> (${docs.length})\n\n${lines.join("\n")}`.slice(0, 4000), [back("dv_grp_tokens")]);
  }

  /** CA or chain:address → every active doc of that token, highest first. */
  async function findTokenDocs(arg, { activeOnly = true } = {}) {
    const raw = String(arg || "").trim();
    if (!raw) return [];
    const q = raw.includes(":") && !raw.startsWith("0x") ? { tokenKey: raw } : { tokenAddress: { $in: [raw, raw.toLowerCase()] } };
    if (activeOnly) q.active = true;
    return Token.find(q).sort({ totalVotes: -1 }).lean();
  }

  // ── 🎬 Banners ──────────────────────────────────────────────────────────
  function bannersMenu(ctx) {
    const rows = banner.KINDS.map((k) => [
      btn(`${KIND_LABEL[k]} Banner${banner.hasBase(k) ? " ✅" : ""}`, `dv_ban_set_${k}`),
      btn("🔬 Test", `dv_ban_test_${k}`),
      btn("↩️ Reset", `dv_ban_reset_${k}`),
    ]);
    rows.push([btn("🧹 Regenerate All Banners", "dv_ban_regen")]);
    rows.push([btn("🎨 Logo Overlay (size / position)", "dv_logo")]);
    rows.push(back());
    return show(
      ctx,
      "🎬 <b>Banners & Media</b>\n\nEach banner = your base image + the token logo + $TICKER.\n✅ = custom base uploaded. Static images (GIF/MP4 later).",
      rows
    );
  }

  async function testBanner(ctx, kind) {
    const cfg = await Config.get();
    const top = (await rankRows({ limit: 1 })).rows[0];
    const token = top ? { ...SAMPLE_TOKEN, ...top, _id: top.id, tokenAddress: top.address } : SAMPLE_TOKEN;
    const file = await banner.buildBanner(token, kind, { brand: cfg.brandName, layout: cfg.bannerLayout, log });
    if (!file) return html(ctx, "❌ The banner could not be drawn (is sharp installed?).");
    const ctxData = { token, standing: SAMPLE_STANDING, cfg, top: SAMPLE_TOP };
    const caption =
      kind === "activation"
        ? render.activationCaption(ctxData)
        : kind === "reminder"
          ? render.reminderCaption(ctxData)
          : kind === "trending"
            ? render.trendingGroupCaption({ token, cfg })
            : render.voteCaption(ctxData);
    return ctx.replyWithPhoto({ source: fs.readFileSync(file) }, { caption, parse_mode: "HTML" });
  }

  async function logoMenu(ctx) {
    const cfg = await Config.get();
    const l = banner.layoutOf(cfg.bannerLayout);
    const rows = LAYOUT_KEYS.map((k) => [
      btn(`${LAYOUT_STEPS[k][1]} −`, `dv_logo_${k}_dec`),
      btn(`${l[k] || "auto"}`, "dv_logo"),
      btn("+", `dv_logo_${k}_inc`),
    ]);
    rows.push([btn("🔬 Test Vote Banner", "dv_ban_test_vote"), btn("🔄 Reset to defaults", "dv_logo_reset")]);
    rows.push(back("dv_grp_banners"));
    return show(ctx, "🎨 <b>Logo Overlay</b>\n\nCanvas 1280×640. Ticker size / Y at 0 = automatic.", rows);
  }

  async function nudgeLayout(ctx, key, dir) {
    const cfg = await Config.get();
    const l = banner.layoutOf(cfg.bannerLayout);
    let cur = l[key];
    if (!cur && (key === "tickerSize" || key === "tickerY")) cur = key === "tickerSize" ? 150 : 440;
    l[key] = cur + dir * LAYOUT_STEPS[key][0];
    await setCfg({ $set: { bannerLayout: banner.layoutOf(l) } });
    return logoMenu(ctx);
  }

  // ── ✨ Look & Wording ───────────────────────────────────────────────────
  const lookMenu = async (ctx) => {
    const cfg = await Config.get();
    return show(ctx, "✨ <b>Look & Wording</b>", [
      [btn("✨ Premium Emojis", "dv_emo")],
      [btn("🏆 Rank Emojis (1..20)", "dv_remo")],
      [btn("⛓ Chain Emojis", "dv_cemo")],
      [btn("✏️ Edit Templates", "dv_tmpl")],
      [btn(`⚡ DexVote Button Link${cfg.trendingUrl ? " ✅" : ""}`, "dv_set_trendurl")],
      [btn(`🏷 Brand: ${cfg.brandName}`, "dv_set_brand")],
      [btn(`📣 Brand handle: ${cfg.brandHandle || "—"}`, "dv_set_handle")],
      back(),
    ]);
  };

  async function emojiMenu(ctx) {
    const cfg = await Config.get();
    const lines = render.EMOJI_SLOTS.map((k) => `${render.emoji(cfg, k)} <code>${k}</code>${cfg.emojis && cfg.emojis[k] && cfg.emojis[k].id ? " ⭐" : ""}`);
    const rows = [];
    for (let i = 0; i < render.EMOJI_SLOTS.length; i += 3) {
      rows.push(render.EMOJI_SLOTS.slice(i, i + 3).map((k) => btn(`${(cfg.emojis && cfg.emojis[k] && cfg.emojis[k].char) || render.DEFAULT_EMOJI[k]} ${k}`, `dv_emo_set_${k}`)));
    }
    rows.unshift([btn("📦 Import Dexvra Emoji Pack", "dv_emo_pack")]);
    rows.push([btn("🧯 Clear All Premium Emojis", "dv_emo_clear")]);
    rows.push(back("dv_grp_look"));
    const premiumCount = render.EMOJI_SLOTS.filter((k) => cfg.emojis && cfg.emojis[k] && cfg.emojis[k].id).length;
    return show(
      ctx,
      `✨ <b>Premium Emojis</b> (${premiumCount}/${render.EMOJI_SLOTS.length} premium${cfg.emojiPack ? ` · pack <code>${render.esc(cfg.emojiPack)}</code>` : ""})\n\n` +
        "Every message the bot sends uses these. 📦 Import fills every slot from the Dexvra emoji pack at once; " +
        "or tap a slot and send its emoji (premium or normal).\n⭐ = premium.\n\n" +
        lines.join("\n"),
      rows
    );
  }

  async function rankEmojiMenu(ctx) {
    const cfg = await Config.get();
    const rows = [];
    for (let i = 1; i <= 20; i += 5) {
      rows.push([0, 1, 2, 3, 4].map((d) => btn(`${(cfg.rankEmojis && cfg.rankEmojis[i + d] && cfg.rankEmojis[i + d].char) || `#${i + d}`}`, `dv_remo_set_${i + d}`)));
    }
    rows.push([btn("🧯 Clear All Rank Emojis", "dv_remo_clear")]);
    rows.push(back("dv_grp_look"));
    return show(ctx, `🏆 <b>Rank Emojis</b>\n\nTap a position, then send its emoji.\n\nNow: ${[1, 2, 3, 4, 5].map((n) => render.medal(n, cfg)).join(" ")} …`, rows);
  }

  async function chainEmojiMenu(ctx) {
    const cfg = await Config.get();
    const set = Object.entries(cfg.chainEmojis || {});
    const lines = set.length ? set.map(([c]) => `${render.chainLabel(cfg, c)} <code>${render.esc(c)}</code>`).join("\n") : "<i>None — chains show as [chain].</i>";
    const rows = set.map(([c]) => [btn(`🗑 ${c}`, `dv_cemo_del_${c}`)]);
    rows.push([btn("➕ Add / Change Chain Emoji", "dv_cemo_add")]);
    rows.push([btn("🧯 Clear All Chain Emojis", "dv_cemo_clear")]);
    rows.push(back("dv_grp_look"));
    return show(ctx, `⛓ <b>Chain Emojis</b>\n\n${lines}`, rows);
  }

  async function templatesMenu(ctx) {
    const cfg = await Config.get();
    const rows = tpl.TEMPLATE_DEFS.map((d) => [btn(`${d.label}${tpl.getSaved(cfg, d.key) ? " ✅" : ""}`, `dv_tmpl_${d.key}`)]);
    rows.push([btn("🧯 Reset All Templates", "dv_tmpl_clear_all")]);
    rows.push(back("dv_grp_look"));
    return show(ctx, "✏️ <b>Edit Templates</b>\n\n✅ = your own wording is saved. Tap one to see it, edit it or reset it.", rows);
  }

  /** The text a template produces with sample data — for previews. */
  function sampleRender(cfg, key) {
    const t = SAMPLE_TOKEN;
    const c = { token: t, standing: SAMPLE_STANDING, cfg, top: SAMPLE_TOP };
    switch (key) {
      case "activation":
        return render.activationCaption(c);
      case "vote":
        return render.voteCaption(c);
      case "reminder":
        return render.reminderCaption(c);
      case "voteSuccess":
        return render.voteSuccessCaption(c);
      case "cooldown":
        return render.esc(render.cooldownToast(cfg, t, 42));
      case "dexvote":
        return render.launcherText({ cfg, top: SAMPLE_TOP });
      case "leaderboard":
        return render.leaderboardText({ rows: SAMPLE_TOP, cfg });
      case "trending":
        return render.trendingText({ rows: SAMPLE_TOP.map((r) => ({ ...r, votes24h: r.totalVotes })), cfg });
      case "wizard":
        return render.wizardText(cfg);
      case "pasteCA":
        return render.pasteCaText(cfg);
      case "autoActivateConfirm":
        return render.activateConfirmText(cfg, t.tokenAddress, "@admin");
      case "setupActiveList":
        return render.setupActiveListText(cfg, [t]);
      case "trendingChannel":
        return render.trendingChannelCaption({ token: t, cfg, by: { username: "buyer" } });
      case "trendingGroup":
        return render.trendingGroupCaption({ token: t, cfg, by: { username: "buyer" } });
      case "buyVotesInvoice":
        return render.buyInvoiceHeader({ token: t, cfg, label: "SOL" });
      case "ownerBypass":
        return render.ownerBypassText({ cfg, token: t, packageSize: 500 });
      case "publicCallout":
        return render.publicCalloutText({ cfg, buyer: "@admin", token: t });
      case "votesLanded":
        return render.votesLandedText({ token: t, packageSize: 300, cfg, by: { username: "buyer" } });
      default:
        return "";
    }
  }

  async function templateCard(ctx, key) {
    const def = tpl.BY_KEY.get(key);
    if (!def) return templatesMenu(ctx);
    const cfg = await Config.get();
    const saved = tpl.getSaved(cfg, key);
    const text = [
      `<b>${render.esc(def.label)}</b>`,
      "",
      `<i>${render.esc(def.description)}</i>`,
      "",
      `Placeholders: ${def.placeholders.length ? def.placeholders.map((p) => `<code>{${p}}</code>`).join(" ") : "—"}`,
      "",
      saved ? "Status: ✅ your own wording" : "Status: built-in default",
    ].join("\n");
    return show(ctx, text, [
      [btn("✏️ Edit", `dv_tmplset_${key}`), btn("👁 Preview", `dv_tmplprev_${key}`)],
      [btn("↩️ Reset to default", `dv_tmplclr_${key}`)],
      back("dv_tmpl"),
    ]);
  }

  // ── ⏱ Behaviour & Timing ────────────────────────────────────────────────
  async function behaviourMenu(ctx) {
    const cfg = await Config.get();
    const n = (k) => btn(`${NUMBERS[k].label} (${render.fmt(cfg[k])}${NUMBERS[k].unit})`, `dv_num_${k}`);
    return show(ctx, "⏱ <b>Behaviour & Timing</b>", [
      [n("cooldownSeconds")],
      [btn(`🎬 Activation Video ${onOff(cfg.activationVideoEnabled)}`, "dv_toggle_activationVideo")],
      [btn(`🕐 Reminder ${onOff(cfg.reminderEnabled)}`, "dv_toggle_reminder")],
      [n("reminderMinutes")],
      [n("periodDays")],
      [n("trendingThreshold")],
      [n("trendingDurationHours")],
      [n("seedLimit")],
      [n("maxVotesPerMinute")],
      [n("topRankThreshold")],
      back(),
    ]);
  }

  // ── 💰 Pricing ──────────────────────────────────────────────────────────
  async function pricingMenu(ctx) {
    const cfg = await Config.get();
    const lines = PRICE_CHAINS.map((c) => {
      const summary = PACKAGE_SIZES.map((s) => `${s}=${packagePrice(cfg, c, s) || "—"}`).join(" · ");
      return `<b>${c}</b> (${wallets.nativeLabel(c)}): <code>${summary}</code>${wallets.unavailableReason(c) ? " ⚠️ not enabled" : ""}`;
    });
    const rows = PRICE_CHAINS.map((c) => [btn(`💳 ${wallets.nativeLabel(c)} · ${c}`, `dv_price_chain_${c}`)]);
    rows.push(back());
    return show(
      ctx,
      `💰 <b>Buy Votes Pricing</b>\n\n<i>Native-coin amount per vote package. 0 = not for sale.\n⚠️ not enabled = no treasury or WALLET_ENC_KEY set for that chain.</i>\n\n${lines.join("\n")}`,
      rows
    );
  }

  async function pricingChain(ctx, chain) {
    const cfg = await Config.get();
    const rows = PACKAGE_SIZES.map((s) => [btn(`⚡ ${s} votes — ${packagePrice(cfg, chain, s) || "—"} ${wallets.nativeLabel(chain)}`, `dv_price_set_${chain}_${s}`)]);
    rows.push(back("dv_pricing"));
    return show(ctx, `💳 <b>${render.esc(chain)}</b> pricing`, rows);
  }

  // ── 🛡 Moderation & Stats ───────────────────────────────────────────────
  async function statsText() {
    const cfg = await Config.get();
    const since = new Date(Date.now() - 86400000);
    const [tokens, groups, votes24, voters24, voters, paid, banned] = await Promise.all([
      Token.countDocuments({ active: true }),
      Token.distinct("groupId", { active: true }).then((g) => g.filter(isTelegramGroup).length),
      Vote.countDocuments({ createdAt: { $gte: since } }),
      Vote.distinct("userId", { createdAt: { $gte: since } }).then((v) => v.length),
      Voter.countDocuments(),
      Invoice.countDocuments({ status: "credited", free: false }),
      Voter.countDocuments({ banned: true }),
    ]);
    // Auto vote: who has it on, for which tokens, and how many went in this round.
    const [autoOn, autoByToken, autoRound] = await Promise.all([
      AutoVote.countDocuments({ enabled: true, byAdmin: true }),
      autoVote.countsByToken(),
      Vote.countDocuments({ source: "auto", createdAt: { $gte: new Date(cfg.periodStartedAt) } }),
    ]);
    const topAuto = Object.entries(autoByToken)
      .sort((a, b) => b[1] - a[1])
      .slice(0, 5)
      .map(([k, n]) => `${render.esc(k)}: ${n}`);
    return [
      `📈 <b>${render.esc(cfg.brandName)} stats</b>`,
      "",
      `Active tokens: ${tokens} in ${groups} group(s)`,
      `Votes 24h: ${render.fmt(votes24)} from ${render.fmt(voters24)} voter(s)`,
      `Voters all-time: ${render.fmt(voters)} · banned: ${render.fmt(banned)}`,
      `Paid packages: ${render.fmt(paid)}`,
      `Auto vote on: ${render.fmt(autoOn)} voter(s) · cast this round: ${render.fmt(autoRound)}`,
      ...(topAuto.length ? [`Auto vote by token: ${topAuto.join(" · ")}`] : []),
      "",
      `Round ${cfg.roundNumber} · resets ${render.fmtDateUtc(roundEndsAt(cfg))}`,
    ].join("\n");
  }
  const modMenu = (ctx) =>
    show(ctx, "🛡 <b>Moderation & Stats</b>", [
      [btn("📊 Stats Dashboard", "dv_stats")],
      [btn("🚫 Ban User", "dv_ban"), btn("✅ Unban User", "dv_unban")],
      back(),
    ]);

  // ── registration ────────────────────────────────────────────────────────
  const cmd = (names, fn) => bot.command(names, gate(fn));
  const act = (trigger, fn) => bot.action(trigger, gate(fn));

  cmd(["dvsettings", "dvadmin"], root);
  cmd("dvtemplates", templatesMenu);
  cmd("dvbanners", bannersMenu);
  cmd("dvreminder", behaviourMenu);
  cmd("dvtokens", tokensMenu);
  cmd("dvemoji", emojiMenu);
  cmd("dvranks", rankEmojiMenu);
  cmd("dvchains", chainEmojiMenu);
  cmd("dvstats", async (ctx) => html(ctx, await statsText()));

  act("dv_adm", root);
  act("dv_grp_tokens", tokensMenu);
  act("dv_grp_banners", bannersMenu);
  act("dv_grp_look", lookMenu);
  act("dv_grp_behaviour", behaviourMenu);
  act("dv_grp_mod", modMenu);
  act("dv_pricing", pricingMenu);

  // tokens
  act("dv_tok_list", listTokens);
  act("dv_tok_add", (ctx) => ask(ctx, "tok_add", "🆕 Send the <b>contract address</b> to add (optionally followed by the chain). It is votable on the website and the Mini App."));
  act("dv_tok_edit", (ctx) => ask(ctx, "tok_edit", "📝 Send <code>&lt;contract address&gt; &lt;new total votes&gt;</code>"));
  act("dv_tok_reset", (ctx) => ask(ctx, "tok_reset", "♻️ Send the <b>contract address</b> whose votes go back to 0."));
  act("dv_tok_pause", (ctx) => ask(ctx, "tok_pause", "⏸ Send the <b>contract address</b> to pause (or resume, if paused)."));
  act("dv_tok_delete", (ctx) => ask(ctx, "tok_delete", "🗑 Send the <b>contract address</b> to deactivate everywhere."));
  act("dv_tok_unpause_all", async (ctx) => {
    const r = await Token.updateMany({ paused: true }, { $set: { paused: false } });
    await html(ctx, `▶️ Unpaused ${r.modifiedCount} token(s).`);
    return tokensMenu(ctx);
  });
  act("dv_tok_period", (ctx) =>
    show(ctx, "⏪ <b>Reset Period?</b>\n\nThis ends the round NOW: the Top 10 is archived and announced, and every count goes back to 0.", [
      [btn("✅ Yes, reset now", "dv_tok_period_go"), btn("❌ Cancel", "dv_grp_tokens")],
    ])
  );
  act("dv_tok_period_go", async (ctx) => {
    const r = await rolloverIfExpired({ force: true, seedDeps: { log } });
    if (!r) return html(ctx, "Nothing rolled (another process just did it?).");
    await jobs.announceRounds();
    return html(ctx, `🏁 Round ${r.number} closed and announced (${r.seeded} token(s) seeded). Round ${r.number + 1} started.`);
  });

  // banners
  act(/^dv_ban_set_(\w+)$/, (ctx) => {
    const kind = ctx.match[1];
    if (!banner.KINDS.includes(kind)) return undefined;
    return ask(ctx, "banner", `${KIND_LABEL[kind]} banner: send the base <b>photo</b> (it is cropped to 1280×640).`, { kind });
  });
  act(/^dv_ban_test_(\w+)$/, (ctx) => (banner.KINDS.includes(ctx.match[1]) ? testBanner(ctx, ctx.match[1]) : undefined));
  act(/^dv_ban_reset_(\w+)$/, async (ctx) => {
    if (!banner.KINDS.includes(ctx.match[1])) return undefined;
    banner.resetBase(ctx.match[1]);
    banner.clearCache();
    return bannersMenu(ctx);
  });
  act("dv_ban_regen", async (ctx) => {
    const n = banner.clearCache();
    await html(ctx, `🧹 Cleared ${n} rendered banner(s); they are redrawn on the next post.`);
    return bannersMenu(ctx);
  });
  act("dv_logo", logoMenu);
  act(new RegExp(`^dv_logo_(${LAYOUT_KEYS.join("|")})_(inc|dec)$`), (ctx) => nudgeLayout(ctx, ctx.match[1], ctx.match[2] === "inc" ? 1 : -1));
  act("dv_logo_reset", async (ctx) => {
    await setCfg({ $set: { bannerLayout: {} } });
    return logoMenu(ctx);
  });

  // look & wording
  act("dv_emo", emojiMenu);
  act("dv_emo_pack", (ctx) =>
    ask(
      ctx,
      "emoji_pack",
      "📦 Send the Dexvra emoji pack link (<code>https://t.me/addemoji/…</code>) or its name.\n\n" +
        "Each slot takes the pack's emoji with the same character (⚡ → vote, 🔥 → trending, ✅ → success…). " +
        "Slots the pack has no match for keep what they have; set them by hand afterwards."
    )
  );
  act(/^dv_emo_set_(\w+)$/, (ctx) =>
    render.EMOJI_SLOTS.includes(ctx.match[1])
      ? ask(ctx, "emoji", `Send the emoji for <code>${ctx.match[1]}</code> (premium or normal). <code>/clear</code> = default.`, { map: "emojis", key: ctx.match[1] })
      : undefined
  );
  act("dv_emo_clear", async (ctx) => {
    await setCfg({ $set: { emojis: {} } });
    return emojiMenu(ctx);
  });
  act("dv_remo", rankEmojiMenu);
  act(/^dv_remo_set_(\d+)$/, (ctx) => {
    const n = Number(ctx.match[1]);
    if (n < 1 || n > 20) return undefined;
    return ask(ctx, "emoji", `Send the label for position <b>#${n}</b> (an emoji, premium or normal). <code>/clear</code> = default.`, { map: "rankEmojis", key: String(n) });
  });
  act("dv_remo_clear", async (ctx) => {
    await setCfg({ $set: { rankEmojis: {} } });
    return rankEmojiMenu(ctx);
  });
  act("dv_cemo", chainEmojiMenu);
  act("dv_cemo_add", (ctx) => ask(ctx, "chain_emoji", "Send <code>&lt;chain&gt; &lt;emoji&gt;</code>, e.g. <code>solana 🟣</code> (premium emoji work)."));
  act(/^dv_cemo_del_([a-z0-9-]+)$/, async (ctx) => {
    await setCfg({ $unset: { [`chainEmojis.${ctx.match[1]}`]: 1 } });
    return chainEmojiMenu(ctx);
  });
  act("dv_cemo_clear", async (ctx) => {
    await setCfg({ $set: { chainEmojis: {} } });
    return chainEmojiMenu(ctx);
  });
  act("dv_tmpl", templatesMenu);
  act("dv_tmpl_clear_all", async (ctx) => {
    await setCfg({ $set: { textTemplates: {} } });
    return templatesMenu(ctx);
  });
  act(/^dv_tmpl_(\w+)$/, (ctx) => templateCard(ctx, ctx.match[1]));
  act(/^dv_tmplset_(\w+)$/, async (ctx) => {
    const def = tpl.BY_KEY.get(ctx.match[1]);
    if (!def) return undefined;
    const cfg = await Config.get();
    const saved = tpl.getSaved(cfg, def.key);
    if (saved) {
      await html(ctx, "Your current text (copy it, edit, send it back):");
      await ctx.reply(saved.text, { entities: saved.entities || [] }).catch(() => {});
    } else {
      await html(ctx, "Currently the built-in default (tap 👁 Preview to see it).");
    }
    return ask(
      ctx,
      "template",
      `✏️ Send the new <b>${render.esc(def.label)}</b>. Formatting and premium emoji are kept.\nPlaceholders: ${def.placeholders.map((p) => `<code>{${p}}</code>`).join(" ") || "—"}\n<code>/clear</code> = built-in default.`,
      { key: def.key }
    );
  });
  act(/^dv_tmplprev_(\w+)$/, async (ctx) => {
    const cfg = await Config.get();
    const body = sampleRender(cfg, ctx.match[1]);
    return body ? html(ctx, body) : undefined;
  });
  act(/^dv_tmplclr_(\w+)$/, async (ctx) => {
    if (!tpl.BY_KEY.has(ctx.match[1])) return undefined;
    await setCfg({ $unset: { [`textTemplates.${ctx.match[1]}`]: 1 } });
    return templateCard(ctx, ctx.match[1]);
  });
  act("dv_set_trendurl", (ctx) => ask(ctx, "trend_url", "⚡ Send the link for the ⚡ DexVote button (https://…). <code>/clear</code> = the DexVote channel."));
  act("dv_set_brand", (ctx) => ask(ctx, "brand", "🏷 Send the brand name (max 40 characters)."));
  act("dv_set_handle", (ctx) => ask(ctx, "handle", "📣 Send the brand handle shown under activation/reminder banners (e.g. @dexvote). <code>/clear</code> = none."));

  // behaviour
  act(/^dv_toggle_(reminder|activationVideo)$/, async (ctx) => {
    const field = `${ctx.match[1]}Enabled`;
    const cfg = await Config.get();
    await setCfg({ $set: { [field]: cfg[field] === false } });
    return behaviourMenu(ctx);
  });
  act(new RegExp(`^dv_num_(${NUM_KEYS.join("|")})$`), (ctx) => {
    const spec = NUMBERS[ctx.match[1]];
    return ask(ctx, "number", `${spec.label}: send a number between ${spec.min} and ${spec.max}.`, { key: ctx.match[1] });
  });

  // pricing
  act(new RegExp(`^dv_price_chain_(${PRICE_CHAINS.join("|")})$`), (ctx) => pricingChain(ctx, ctx.match[1]));
  act(new RegExp(`^dv_price_set_(${PRICE_CHAINS.join("|")})_(\\d+)$`), (ctx) => {
    const [chain, size] = [ctx.match[1], Number(ctx.match[2])];
    if (!PACKAGE_SIZES.includes(size)) return undefined;
    return ask(ctx, "price", `💳 ${size} votes on <b>${chain}</b>: send the price in ${wallets.nativeLabel(chain)} (0 = not for sale).`, { chain, size });
  });

  // moderation
  act("dv_stats", async (ctx) => show(ctx, await statsText(), [back("dv_grp_mod")]));
  act("dv_ban", (ctx) => ask(ctx, "ban", "🚫 Send <code>&lt;telegram user id&gt; [reason]</code>."));
  act("dv_unban", (ctx) => ask(ctx, "unban", "✅ Send the <b>telegram user id</b> to unban."));

  // ── the awaited input ───────────────────────────────────────────────────
  function emojiFrom(msg) {
    const text = msg.text || "";
    const ce = (msg.entities || []).find((e) => e.type === "custom_emoji");
    if (ce) return { char: text.slice(ce.offset, ce.offset + ce.length), id: String(ce.custom_emoji_id) };
    const t = text.trim();
    return t && t.length <= 16 ? { char: t } : null;
  }

  async function consume(ctx, st) {
    const msg = ctx.message;
    const text = (msg.text || msg.caption || "").trim();
    const isClear = /^\/clear\b/i.test(text);
    const done = (t) => html(ctx, t);
    switch (st.step) {
      case "template": {
        const key = st.data.key;
        if (isClear) {
          await setCfg({ $unset: { [`textTemplates.${key}`]: 1 } });
          return done("✅ Reset to the built-in default.");
        }
        const body = msg.text != null ? msg.text : msg.caption;
        const entities = msg.text != null ? msg.entities : msg.caption_entities;
        if (!body || !body.trim()) return done("❌ Send the template as text.");
        if (/^\s*https?:\/\/\S+\s*$/.test(body)) return done("❌ That is only a link — not saved. Send the full template text.");
        const before = await Config.get();
        const prev = tpl.getSaved(before, key);
        await setCfg({ $set: { [`textTemplates.${key}`]: { text: body, entities: entities || [] } } });
        // Preview with sample data; a template Telegram cannot parse is rolled back.
        const after = await Config.get();
        try {
          await html(ctx, sampleRender(after, key));
        } catch (e) {
          await setCfg(prev ? { $set: { [`textTemplates.${key}`]: prev } } : { $unset: { [`textTemplates.${key}`]: 1 } });
          return done(`❌ Telegram rejected that template, so it was NOT saved:\n<code>${render.esc(e.description || e.message)}</code>`);
        }
        return done("✅ Saved. ☝️ That is how it looks with sample data.");
      }
      case "emoji_pack": {
        const name = packName(text);
        if (!name) return done("❌ Send a pack link like <code>https://t.me/addemoji/DexvraEmoji</code> or the pack name.");
        let r;
        try {
          r = await importPack(ctx.telegram, name, Config);
        } catch (e) {
          return done(`❌ Telegram could not open the pack <code>${render.esc(name)}</code>:\n<code>${render.esc(e.description || e.message)}</code>`);
        }
        const got = Object.keys(r.emojis);
        if (!got.length && !Object.keys(r.rankEmojis).length) {
          return done(
            `❌ No slot matched in <code>${render.esc(name)}</code> (it has: ${render.esc(r.packChars.join(" ") || "no custom emoji")}).\n` +
              "Set the slots by hand: tap a slot, then send the emoji from the pack."
          );
        }
        const prem = (v) => `<tg-emoji emoji-id="${v.id}">${render.esc(v.char)}</tg-emoji>`;
        await done(
          [
            `✅ <b>${got.length}/${render.EMOJI_SLOTS.length}</b> slots now use <code>${render.esc(name)}</code>:`,
            got.map((k) => `${prem(r.emojis[k])} <code>${k}</code>`).join("  "),
            Object.keys(r.rankEmojis).length ? `Ranks: ${Object.values(r.rankEmojis).map(prem).join(" ")}` : "",
            r.missing.length ? `\n⚪ Not in the pack (set by hand if you want): ${r.missing.map((k) => `<code>${k}</code>`).join(" ")}` : "",
          ]
            .filter(Boolean)
            .join("\n")
        );
        return emojiMenu(ctx);
      }
      case "emoji": {
        const field = `${st.data.map}.${st.data.key}`;
        if (isClear) {
          await setCfg({ $unset: { [field]: 1 } });
          return done("✅ Back to the default.");
        }
        const e = emojiFrom(msg);
        if (!e) return done("❌ Send one emoji.");
        await setCfg({ $set: { [field]: e } });
        return done(`✅ Saved: ${e.id ? `<tg-emoji emoji-id="${e.id}">${render.esc(e.char)}</tg-emoji> (premium)` : render.esc(e.char)}`);
      }
      case "chain_emoji": {
        const m = (msg.text || "").match(/^\s*([a-zA-Z0-9-]{2,20})\s+(\S+)/);
        if (!m) return done("❌ Send <code>&lt;chain&gt; &lt;emoji&gt;</code>.");
        const chain = m[1].toLowerCase();
        const rest = { ...msg, text: (msg.text || "").slice((msg.text || "").indexOf(m[2])) };
        const shift = (msg.text || "").indexOf(m[2]);
        rest.entities = (msg.entities || []).map((x) => ({ ...x, offset: x.offset - shift })).filter((x) => x.offset >= 0);
        const e = emojiFrom(rest);
        if (!e) return done("❌ Send one emoji after the chain.");
        await setCfg({ $set: { [`chainEmojis.${chain}`]: e } });
        return done(`✅ ${render.esc(chain)} → ${e.id ? `<tg-emoji emoji-id="${e.id}">${render.esc(e.char)}</tg-emoji>` : render.esc(e.char)}`);
      }
      case "number": {
        const spec = NUMBERS[st.data.key];
        const n = Number(text);
        if (!Number.isFinite(n) || n < spec.min || n > spec.max) return done(`❌ Send a number between ${spec.min} and ${spec.max}.`);
        await setCfg({ $set: { [st.data.key]: n } });
        return done(`✅ ${spec.label} = ${render.fmt(n)}${spec.unit}`);
      }
      case "price": {
        const n = Number(text.replace(",", "."));
        if (!Number.isFinite(n) || n < 0 || n > 1e6) return done("❌ Send a number (0 = not for sale).");
        await setCfg({ $set: { [`votePackagePricing.${st.data.chain}.${st.data.size}`]: n } });
        return done(`✅ ${st.data.size} votes on ${st.data.chain} = ${n} ${wallets.nativeLabel(st.data.chain)}`);
      }
      case "trend_url": {
        if (isClear) {
          await setCfg({ $set: { trendingUrl: "" } });
          return done("✅ DexVote button link cleared (back to the DexVote channel).");
        }
        if (!render.safeUrl(text)) return done("❌ Send an https:// link.");
        await setCfg({ $set: { trendingUrl: render.safeUrl(text) } });
        return done(`✅ ⚡ DexVote button → ${render.esc(render.safeUrl(text))}`);
      }
      case "brand": {
        if (!text) return done("❌ Send a name.");
        await setCfg({ $set: { brandName: text.slice(0, 40) } });
        return done(`✅ Brand = ${render.esc(text.slice(0, 40))}`);
      }
      case "handle": {
        const v = isClear ? "" : text.slice(0, 40);
        await setCfg({ $set: { brandHandle: v } });
        return done(`✅ Brand handle = ${render.esc(v || "(none)")}`);
      }
      case "banner": {
        const photos = msg.photo;
        if (!photos) return done("❌ Send a photo.");
        const link = await ctx.telegram.getFileLink(photos[photos.length - 1].file_id);
        const res = await fetch(String(link));
        if (!res.ok) return done("❌ Could not download that photo.");
        await banner.saveBase(st.data.kind, Buffer.from(await res.arrayBuffer()));
        banner.clearCache();
        await done(`✅ ${KIND_LABEL[st.data.kind]} banner saved. Test:`);
        return testBanner(ctx, st.data.kind);
      }
      case "tok_add": {
        const address = findAddress(text);
        if (!address) return done("❌ That doesn't look like a contract address.");
        const chain = text.split(/\s+/).find((a) => /^[a-z][a-z0-9-]{1,20}$/.test(a) && !addressFamily(a)) || null;
        try {
          const { token } = await activate({ address, chain, groupId: SEED_GROUP_ID, groupTitle: "Added by operator", activatedBy: String(ctx.from.id) });
          jobs.triggerBoard();
          return done(`✅ Added <b>${render.sym(token)}</b> <code>[${render.esc(token.chain)}]</code>.`);
        } catch (e) {
          return done(`❌ ${render.esc(e instanceof ActivationError ? e.message : "Could not add it.")}`);
        }
      }
      case "tok_edit": {
        const [arg, num] = text.split(/\s+/);
        const n = Number(num);
        const docs = await findTokenDocs(arg);
        if (!docs.length || !Number.isInteger(n) || n < 0) return done("❌ Send <code>&lt;contract address&gt; &lt;new total votes&gt;</code> for an active token.");
        // The highest doc absorbs the change so the token's combined total is exactly n.
        const others = docs.slice(1).reduce((s, d) => s + (d.totalVotes || 0), 0);
        const mine = Math.max(0, n - others);
        await Token.updateOne({ _id: docs[0]._id }, { $set: { totalVotes: mine, periodVotes: mine } });
        poster.scheduleActivationRefresh(docs[0]._id);
        jobs.triggerBoard();
        return done(`✅ <b>${render.sym(docs[0])}</b> total = ${render.fmt(mine + others)}`);
      }
      case "tok_reset": {
        const docs = await findTokenDocs(text);
        if (!docs.length) return done("❌ No active token with that address.");
        await Token.updateMany({ _id: { $in: docs.map((d) => d._id) } }, { $set: { totalVotes: 0, periodVotes: 0, lastTrendingThreshold: 0, trendingUntil: null } });
        docs.forEach((d) => poster.scheduleActivationRefresh(d._id));
        jobs.triggerBoard();
        return done(`♻️ <b>${render.sym(docs[0])}</b> votes reset in ${docs.length} group(s).`);
      }
      case "tok_pause": {
        const docs = await findTokenDocs(text);
        if (!docs.length) return done("❌ No active token with that address.");
        const paused = !docs[0].paused;
        await Token.updateMany({ _id: { $in: docs.map((d) => d._id) } }, { $set: { paused } });
        return done(`${paused ? "⏸ Paused" : "▶️ Resumed"} <b>${render.sym(docs[0])}</b> in ${docs.length} group(s).`);
      }
      case "tok_delete": {
        const docs = await findTokenDocs(text);
        if (!docs.length) return done("❌ No active token with that address.");
        await Token.updateMany({ _id: { $in: docs.map((d) => d._id) } }, { $set: { active: false } });
        for (const d of docs) {
          if (d.cardMessageId && isTelegramGroup(d.groupId)) await ctx.telegram.unpinChatMessage(d.groupId, { message_id: d.cardMessageId }).catch(() => {});
        }
        jobs.triggerBoard();
        return done(`🗑 <b>${render.sym(docs[0])}</b> deactivated in ${docs.length} group(s).`);
      }
      case "ban": {
        const [userId, ...reason] = text.split(/\s+/);
        if (!/^\d+$/.test(userId || "")) return done("❌ Send a numeric telegram user id.");
        await Voter.updateOne({ userId }, { $set: { banned: true, bannedReason: reason.join(" ") } }, { upsert: true });
        return done(`🚫 Banned ${userId}.`);
      }
      case "unban": {
        if (!/^\d+$/.test(text)) return done("❌ Send a numeric telegram user id.");
        await Voter.updateOne({ userId: text }, { $set: { banned: false, bannedReason: "" } });
        return done(`✅ Unbanned ${text}.`);
      }
      default:
        return undefined;
    }
  }

  bot.on("message", async (ctx, next) => {
    if (!ctx.from || !isDm(ctx)) return next();
    const st = steps.get(String(ctx.from.id));
    if (!st) return next();
    if (st.expiresAt < Date.now() || st.chatId !== ctx.chat.id) {
      steps.delete(String(ctx.from.id));
      return next();
    }
    if (!isOperator(ctx)) return next();
    const text = (ctx.message.text || "").trim();
    if (/^\/cancel\b/i.test(text)) {
      steps.delete(String(ctx.from.id));
      return html(ctx, "↩️ Cancelled.");
    }
    // Any other command (except /clear) leaves the step and runs normally.
    if (text.startsWith("/") && !/^\/clear\b/i.test(text)) {
      steps.delete(String(ctx.from.id));
      return next();
    }
    steps.delete(String(ctx.from.id));
    log.log(`[panel] ${ctx.from.id} → ${st.step} ${JSON.stringify(st.data)} "${text.slice(0, 40)}"`);
    try {
      return await consume(ctx, st);
    } catch (e) {
      log.error("[panel]", e);
      return html(ctx, `❌ ${render.esc(e.description || e.message)}`);
    }
  });

  return { root, statsText, steps };
}

module.exports = { registerAdminPanel, SAMPLE_TOKEN };
