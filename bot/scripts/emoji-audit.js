#!/usr/bin/env node
/**
 * npm run emoji:audit — is every emoji the bots send a Dexvra emoji, on THIS box?
 *
 * The saved data lives only on the server (data/templates.json, the 😀 swaps in
 * templates.emoji.json, the trending board), so whether an old premium emoji or
 * a plain one is still in there cannot be answered from a checkout. This reads
 * it, read-only, and says per template and per board slot:
 *
 *   • another pack's premium emoji → which Dexvra emoji it now goes out as
 *     (templates.dexvraFor, the rule the bots apply at render), or that Dexvra
 *     has nothing for its character and it stays as it was;
 *   • a plain emoji → animates as Dexvra's, or has no Dexvra twin;
 *   • a legacy HTML template, whose plain emoji are never promoted.
 *
 * It changes nothing. What it names is fixed in @dexvraadminbot: ♻️ Reset
 * default on that template, or 😀 Swap emoji to a Dexvra one.
 *
 * Exit 0 always: it is a report. Nothing published is said first, because then
 * nothing is replaced at all.
 */
require("../src/config/loadEnv").loadEnv();

const dexvra = require("../../shared/emoji/dexvraIds");
const pe = require("../src/config/premiumEmoji");
const tpl = require("../src/templates");
const premium = require("../src/premium");
const { loadJSONSync } = require("../src/helpers/persist");

const PICTO = /\p{Extended_Pictographic}/u;
// an emoji, or a stand-in (𝕏 ◎ ⧫ ⟠ ✓): a character Unicode calls a letter or a
// symbol but the bot uses as an icon — the audit walked past 𝕏 as the render did
const isIcon = (g) => PICTO.test(g) || Object.prototype.hasOwnProperty.call(dexvra.STAND_INS, String(g).replace(/️/g, ""));
const SEG = new Intl.Segmenter("en", { granularity: "grapheme" });

/**
 * Every emoji in one stored value: `{ ch, id|null, at }`, whatever its shape —
 * an admin-pasted {text, entities}, a markup string, or legacy HTML.
 */
function emojiIn(val) {
  const out = [];
  if (val && typeof val === "object" && val.text != null) {
    const text = String(val.text);
    const covered = [];
    for (const e of val.entities || []) {
      if (e.type !== "custom_emoji") continue;
      out.push({ ch: text.slice(e.offset, e.offset + e.length), id: String(e.custom_emoji_id), after: text.slice(e.offset + e.length) });
      covered.push([e.offset, e.offset + e.length]);
    }
    let off = 0;
    for (const { segment: g } of SEG.segment(text)) {
      const at = off;
      off += g.length;
      if (isIcon(g) && !covered.some(([a, b]) => at >= a && at < b)) out.push({ ch: g, id: null });
    }
    return out;
  }
  let s = String(val == null ? "" : val);
  const take = (re) => {
    s = s.replace(re, (m, a, b, at, all) => {
      const [id, ch] = re.source.startsWith("<") ? [a, b] : [b, a];
      out.push({ ch, id, after: all.slice(at + m.length) });
      return " ";
    });
  };
  take(/\[([^[\]()`*\n]+)\]\(emoji\/(\d+)\)/g);
  take(/<tg-emoji\s+emoji-id="(\d+)"\s*>([^<]*)<\/tg-emoji>/g);
  for (const { segment: g } of SEG.segment(s.replace(/<[^>]*>/g, " "))) if (isIcon(g)) out.push({ ch: g, id: null });
  return out;
}

/** What each emoji of a stored value goes out as. */
function classify(val) {
  const html = typeof val === "string" && !premium.hasPremiumMarkup(val) && premium.looksLikeHtml(val);
  const r = { ours: 0, replaced: [], kept: [], promoted: 0, plain: [], token: 0, html };
  for (const e of emojiIn(val)) {
    if (e.id) {
      if (dexvra.isDexvraId(e.id)) r.ours++;
      else if (!pe.isForeign(e.id)) r.token++; // a token's own logo emoji
      else {
        const to = tpl.dexvraFor(e.id, e.after, e.ch);
        if (to) r.replaced.push(e.ch);
        else r.kept.push(e.ch);
      }
    } else if (!html && (dexvra.idForChar(e.ch) || dexvra.standIn(e.ch))) r.promoted++;
    else r.plain.push(e.ch);
  }
  return r;
}

// The slot templates are not read by CHARACTER but by the meaning of each slot
// (a chain's line is that chain's mark, the raid row's third field is the
// repost icon), so the audit reads them through the bot's own readers — or it
// would report another pack's 🟠 in chain_emojis as "stays as it is" over a
// post that draws Solana's mark there. ("liat ini mengapa seperti ini")
const SLOT_READERS = {
  chain_emojis: () => Object.values(require("../src/channels/format").emojiMapTemplate("chain_emojis")),
  tier_emojis: () => Object.values(require("../src/channels/format").emojiMapTemplate("tier_emojis")),
  social_emojis: () => Object.values(require("../src/channels/format").emojiMapTemplate("social_emojis")),
  liq_emoji: () => [require("../src/channels/format").liqEmoji()],
  raid_style: () => tpl.slotRowParts("raid_style", tpl.RAID_STYLE_SLOTS),
  group_buy_style: () => tpl.slotRowParts("group_buy_style", tpl.BUY_STYLE_SLOTS),
};

/** What one template goes out as: a slot through its reader, anything else by classify(). */
function auditTemplate(key) {
  const raw = classify(tpl.getRawValue(key));
  const read = SLOT_READERS[key];
  if (!read) return raw;
  const out = classify(read().join(" "));
  // what the reader resolved is what goes out; the foreign emoji it replaced are
  // the stored ones it no longer shows
  return { ...out, replaced: [...raw.replaced, ...raw.kept].slice(out.kept.length), html: false };
}

function main() {
  const build = require("../src/helpers/build");
  const tty = process.stdout.isTTY;
  const G = tty ? "\x1b[32m" : "", R = tty ? "\x1b[31m" : "", Y = tty ? "\x1b[33m" : "", D = tty ? "\x1b[2m" : "", X = tty ? "\x1b[0m" : "";
  // each character with its code points: 🔐 and 🔏 look alike at terminal size,
  // and a fix for the wrong one is no fix (the first run of this was read that way)
  const cp = (ch) => [...String(ch)].filter((c) => c !== "\uFE0F").map((c) => "U+" + c.codePointAt(0).toString(16).toUpperCase()).join("+");
  const uniq = (a) => [...new Set(a)].map((ch) => `${ch} (${cp(ch)})`).join(" ");
  console.log(`\nIs every emoji the bots send a Dexvra emoji?   ${D}build ${build.stamp()}${X}\n`);
  if (!dexvra.loaded()) {
    console.log(`${R}✗${X} The Dexvra emoji sets are not published on this box (no shared/emoji/ids*.json with ids).`);
    console.log(`  ${D}Nothing is replaced until they are. In bot/: npm run emoji:publish, then restart the bots.${X}\n`);
    return;
  }
  console.log(`${G}✓${X} Dexvra emoji published on this box\n`);

  console.log("Templates (saved copies and 😀 swaps included)");
  let clean = 0, replaced = 0, replacedIn = 0, promoted = 0;
  const notes = [];
  for (const key of tpl.keys()) {
    const c = auditTemplate(key);
    promoted += c.promoted;
    if (c.replaced.length) { replaced += c.replaced.length; replacedIn++; }
    const label = (tpl.meta(key) || {}).label || key;
    if (c.kept.length) notes.push(`${Y}⚠${X} ${key} (${label}): another pack's ${uniq(c.kept)} — Dexvra has none for it, so it stays as it is`);
    if (c.html && c.plain.length) notes.push(`${Y}⚠${X} ${key} (${label}): a legacy HTML template, so its plain ${uniq(c.plain)} never animate — ♻️ Reset default turns it back into a normal template`);
    else if (c.plain.length) notes.push(`${D}·${X} ${key} (${label}): plain ${uniq(c.plain)} — no Dexvra emoji for that character`);
    if (!c.kept.length && !c.plain.length) clean++;
  }
  console.log(`  ${G}✓${X} ${clean} of ${tpl.keys().length} templates: every emoji goes out as Dexvra's`);
  if (replaced) console.log(`  ${G}✓${X} ${replaced} old-pack emoji in ${replacedIn} template(s) go out as Dexvra's (replaced at render; the saved file is not rewritten)`);
  console.log(`  ${D}${promoted} plain emoji animate as Dexvra's${X}`);
  for (const n of notes) console.log(`  ${n}`);

  console.log("\nTrending board");
  const board = loadJSONSync("trendingBoard.json", {}) || {};
  const tb = require("../src/services/trendingBoard");
  const slots = [
    ...(Array.isArray(board.rankEmojis) ? board.rankEmojis : []).map((v, i) => [`rank ${i + 1}`, v, tb.rankBadge(i + 1)]),
    ...Object.entries(board.chainLogos || {}).map(([c, v]) => [`chain ${c}`, v, tb.chainLogo(c)]),
    ["title", board.titleEmoji, tb.titleEmoji()],
    ["new mark", board.newEmoji, tb.newEmoji()],
  ].filter(([, v]) => v != null && String(v).trim());
  let boardOk = 0;
  for (const [name, saved, shown] of slots) {
    const id = pe.idOf(shown);
    if (id && dexvra.isDexvraId(id)) boardOk++;
    else console.log(`  ${Y}⚠${X} ${name}: saved ${saved} shows as ${shown} — not a Dexvra emoji (😀 in @dexvraadminbot → 🔥 Trending board to change it)`);
  }
  console.log(`  ${G}✓${X} ${boardOk} of ${slots.length} saved board emoji show as Dexvra's${slots.length ? "" : " (nothing saved: the board uses Dexvra's own)"}`);

  console.log(`\n${D}Left as written on purpose: a token's own logo emoji, button labels (Telegram draws none there), channel posts sent without the GramJS premium account.${X}\n`);
}

if (require.main === module) main();
module.exports = { emojiIn, classify, auditTemplate, SLOT_READERS };
