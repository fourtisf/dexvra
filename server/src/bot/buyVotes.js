"use strict";
/**
 * Buy Votes in the bot (FourVote's buyVotes.js):
 *
 *   1. A group admin taps "⚡ Buy Votes" on a banner → the package picker
 *      arrives in their DM (the wallet address stays out of the group),
 *      and a public callout in the group points them there.
 *   2. They pick 100 / 300 / 500 / 1000 → a temp wallet + exact amount.
 *   3. "✅ Confirm Payment" polls the wallet for 5 minutes; a watcher keeps
 *      checking every 20s for 24h anyway.
 *   4. Paid → "+N votes just landed" in the group, the pinned banner
 *      re-captioned, trending checked, funds swept to the treasury.
 *
 * Operators (ADMIN_IDS) get packages free, like FourVote's isAdminUser.
 */
const config = require("../config");
const { Token, Invoice } = require("../models");
const buy = require("../services/buyService");
const defaultWallets = require("../lib/wallets");
const render = require("./render");

const CONFIRM_POLL_MS = 10000;
const CONFIRM_WINDOW_MS = 5 * 60 * 1000;
const WATCH_MS = 20000;

const fmtAmt = (n) => String(Number(n.toPrecision(6)));

function registerBuyVotes(bot, { poster, isOperator, isAdminOf, log = console, wallets = defaultWallets, pollMs = CONFIRM_POLL_MS }) {
  const polling = new Set();

  async function announce(result) {
    const { invoice, token, trending } = result || {};
    if (!token) return;
    const { isTelegramGroup } = require("../models/Token");
    if (isTelegramGroup(token.groupId)) {
      poster.groupQ.enqueue(token.groupId, null, () =>
        bot.telegram.sendMessage(token.groupId, render.votesLandedText({ token, packageSize: invoice.packageSize }), {
          parse_mode: "HTML",
          link_preview_options: { is_disabled: true },
        })
      );
      poster.scheduleActivationRefresh(token._id);
    }
    poster.listeners.board();
    if (trending) {
      const by = { username: invoice.buyerUsername, firstName: invoice.buyerFirstName, userId: invoice.buyerId };
      poster.announceTrending(trending.token, by).catch(() => {});
    }
    if (!invoice.free) {
      bot.telegram
        .sendMessage(
          invoice.buyerId,
          `✅ <b>Payment received!</b> +${render.fmt(invoice.packageSize)} votes credited to <b>$${render.esc(invoice.symbol)}</b>.\n\n🚀 Total Dexvotes: ${render.fmt(token.totalVotes)}`,
          { parse_mode: "HTML" }
        )
        .catch(() => {});
      buy.sweepInvoice(invoice._id, { wallets }).then((s) => {
        if (s && !s.ok) log.warn(`[buy] sweep ${invoice._id} failed: ${s.error}`);
        else if (s) log.log(`[buy] swept ${invoice._id} → treasury tx ${s.tx}`);
      });
    }
    log.log(`[buy] +${invoice.packageSize} → ${invoice.tokenKey} by ${invoice.buyerId}${invoice.free ? " (free)" : ""}`);
  }

  async function handleResult(r) {
    if (r && r.state === "paid" && r.credit) await announce(r.credit);
    return r;
  }

  // 1. the banner button
  bot.action(/^dv_buy_([a-f0-9]{24})$/, async (ctx) => {
    const token = await Token.findById(ctx.match[1]).lean();
    if (!token || !token.active) return ctx.answerCbQuery("DexVote isn't active for this token.", { show_alert: true });
    const chatId = ctx.chat && String(ctx.chat.id);
    if (chatId !== String(token.groupId)) return ctx.answerCbQuery("Token doesn't match this group.", { show_alert: true });
    if (!(await isAdminOf(ctx, token.groupId))) return ctx.answerCbQuery("Group admins only.", { show_alert: true });
    await ctx.answerCbQuery("Check your DMs ✉️");

    const why = isOperator(ctx) ? "" : wallets.unavailableReason(token.chain);
    const label = wallets.nativeLabel(token.chain);
    const cfg = await require("../models").Config.get();
    const rows = why
      ? []
      : buy.PACKAGE_SIZES.map((size) => {
          const p = buy.packagePrice(cfg, token.chain, size);
          return [
            p > 0 || isOperator(ctx)
              ? { text: `⚡ ${size} votes — ${isOperator(ctx) ? "free" : `${fmtAmt(p)} ${label}`}`, callback_data: `dv_buypkg_${token._id}_${size}` }
              : { text: `⚡ ${size} votes — (not configured)`, callback_data: "dv_buy_unconfigured" },
          ];
        });
    rows.push([{ text: "✖ Cancel", callback_data: "dv_buy_cancel" }]);
    const head = why
      ? [
          `⚡ <b>Buy Votes for $${render.esc(token.symbol)}</b>`,
          "",
          `Chain: <code>${render.esc(token.chain)}</code>`,
          "",
          `❌ Paid vote packages on <b>${render.esc(label)}</b> aren't enabled yet.`,
          "",
          "<i>Vote organically with the community in the group meanwhile — every vote still counts toward the trending threshold.</i>",
        ]
      : [
          `⚡ <b>Buy Votes for $${render.esc(token.symbol)}</b>`,
          "",
          `Chain: <code>${render.esc(token.chain)}</code>`,
          `Pay with: <b>${render.esc(label)}</b>`,
          "",
          `<i>Pick a package — votes are credited right after on-chain confirmation. Every ${render.fmt(cfg.trendingThreshold)} votes puts the token on DexTrending for ${cfg.trendingDurationHours}h.</i>`,
        ];
    const mention = ctx.from.username
      ? `@${render.esc(ctx.from.username)}`
      : `<a href="tg://user?id=${ctx.from.id}">${render.esc(ctx.from.first_name || "Admin")}</a>`;
    try {
      await bot.telegram.sendMessage(ctx.from.id, head.join("\n"), { parse_mode: "HTML", reply_markup: { inline_keyboard: rows } });
      await ctx.reply(`⚡ ${mention}, please open your private chat with @${render.esc(config.botUsername)} to choose your vote package.`, {
        parse_mode: "HTML",
        reply_to_message_id: ctx.callbackQuery.message && ctx.callbackQuery.message.message_id,
      }).catch(() => {});
    } catch (_) {
      await ctx.reply(
        `⚠️ ${mention}, I couldn't send you a DM. Please open @${render.esc(config.botUsername)} (tap the bot's name → <i>Send Message</i> → /start), then come back and tap <b>⚡ Buy Votes</b> again.`,
        { parse_mode: "HTML" }
      ).catch(() => {});
    }
    return undefined;
  });

  bot.action("dv_buy_cancel", async (ctx) => {
    await ctx.answerCbQuery("Cancelled.");
    return ctx.deleteMessage().catch(() => {});
  });
  bot.action("dv_buy_unconfigured", (ctx) => ctx.answerCbQuery("This package has no price yet.", { show_alert: true }));

  // 2. a package
  bot.action(/^dv_buypkg_([a-f0-9]{24})_(\d+)$/, async (ctx) => {
    const size = Number(ctx.match[2]);
    if (!buy.PACKAGE_SIZES.includes(size)) return ctx.answerCbQuery("Unknown package.");
    const token = await Token.findById(ctx.match[1]).lean();
    if (!token || !token.active) return ctx.answerCbQuery("DexVote isn't active for this token.", { show_alert: true });
    // The tap is in DM: re-check that this user still administers the group.
    if (!(await isAdminOf(ctx, token.groupId))) return ctx.answerCbQuery("Group admins only.", { show_alert: true });
    await ctx.answerCbQuery();

    if (isOperator(ctx)) {
      const r = await buy.grantFree({ token, buyer: ctx.from, size });
      await announce(r);
      return ctx.editMessageText(`✅ +${size} votes credited to <b>$${render.esc(token.symbol)}</b> (operator, free).`, { parse_mode: "HTML" }).catch(() => {});
    }
    if (wallets.unavailableReason(token.chain)) return ctx.reply("❌ Paid vote packages aren't enabled for this chain yet.");

    let inv;
    try {
      inv = await buy.createInvoice({ token, buyer: ctx.from, size, wallets });
    } catch (e) {
      log.error("[buy] createInvoice:", e.message);
      return ctx.reply("❌ Could not create the invoice, try again in a minute.");
    }
    const label = wallets.nativeLabel(inv.chain);
    const text = [
      `⚡ <b>${size} votes for $${render.esc(inv.symbol)}</b>`,
      "",
      `Send exactly <b>${fmtAmt(inv.amount)} ${render.esc(label)}</b> on <b>${render.esc(inv.chain)}</b> to:`,
      `<code>${render.esc(inv.address)}</code>`,
      "",
      `⏳ This quote is valid for 30 minutes. Then tap <b>✅ Confirm Payment</b>.`,
      "<i>This wallet is only for this order. Do not send any other token to it.</i>",
    ].join("\n");
    return ctx.editMessageText(text, {
      parse_mode: "HTML",
      reply_markup: {
        inline_keyboard: [
          [{ text: "✅ Confirm Payment", callback_data: `dv_buypay_${inv._id}` }],
          [{ text: "✖ Cancel", callback_data: "dv_buy_cancel" }],
        ],
      },
    });
  });

  // 3. confirm → poll for 5 minutes, off the update loop
  bot.action(/^dv_buypay_([a-f0-9]{24})$/, async (ctx) => {
    const inv = await Invoice.findById(ctx.match[1]).lean();
    if (!inv || inv.buyerId !== String(ctx.from.id)) return ctx.answerCbQuery("Not your invoice.", { show_alert: true });
    if (inv.status === "credited") return ctx.answerCbQuery("Already credited ✅", { show_alert: true });
    if (polling.has(String(inv._id))) return ctx.answerCbQuery("Still checking…");
    await ctx.answerCbQuery("Checking the payment…");
    const status = await ctx.reply("🔎 We are detecting and verifying your payment…").catch(() => null);
    polling.add(String(inv._id));
    (async () => {
      const until = Date.now() + CONFIRM_WINDOW_MS;
      let r;
      try {
        for (;;) {
          r = await handleResult(await buy.checkInvoice(inv._id, { wallets }));
          if (["paid", "done", "expired"].includes(r.state) || Date.now() >= until) break;
          await new Promise((res) => setTimeout(res, pollMs));
        }
      } finally {
        polling.delete(String(inv._id));
      }
      if (r.state === "paid" || r.state === "done") return; // announce() DMs the buyer
      const label = wallets.nativeLabel(inv.chain);
      const got = r.received && r.received !== "0" ? wallets.fromBase(r.received, inv.chain) : "0";
      const text =
        r.state === "underpaid"
          ? `⚠️ Only <b>${got} ${label}</b> of <b>${fmtAmt(inv.amount)} ${label}</b> arrived so far. Send the rest to the same address; I keep watching it for 24h.`
          : r.state === "error"
            ? "⚠️ I couldn't read the blockchain right now. I keep checking in the background — do NOT send again."
            : `❌ No payment seen yet on <code>${render.esc(inv.address)}</code>. If you already sent it, it will be credited automatically when it arrives (I watch this wallet for 24h). Do NOT pay twice.`;
      if (status) await bot.telegram.editMessageText(status.chat.id, status.message_id, undefined, text, { parse_mode: "HTML" }).catch(() => {});
    })().catch((e) => log.error("[buy] confirm poll:", e.message));
    return undefined;
  });

  // 4. background watcher: late payments and taps that never came
  let timer = null;
  async function watch() {
    const list = await buy.watchList();
    for (const inv of list) {
      if (polling.has(String(inv._id))) continue;
      await handleResult(await buy.checkInvoice(inv._id, { wallets })).catch(() => {});
    }
    // Sweeps that failed (or never ran because the process restarted), at
    // most one attempt per invoice every 10 minutes.
    const unswept = await Invoice.find({
      status: "credited",
      free: false,
      sweptAt: null,
      updatedAt: { $lt: new Date(Date.now() - 10 * 60000) },
    })
      .limit(10)
      .lean();
    for (const inv of unswept) await buy.sweepInvoice(inv._id, { wallets });
  }
  function start() {
    timer = setInterval(() => watch().catch((e) => log.warn("[buy] watch:", e.message)), WATCH_MS);
    if (timer.unref) timer.unref();
  }
  function stop() {
    clearInterval(timer);
  }

  return { start, stop, watch, announce };
}

module.exports = { registerBuyVotes };
