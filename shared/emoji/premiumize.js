// One owner for "an HTML message text → the same text with Dexvra's custom
// emoji in it", for every bot that sends HTML: the trade bot (premiumEmoji.js)
// and the main/admin bots' outgoing decorator (bot/src/helpers/premiumOut.js).
// Two copies of an HTML walker is how one of them comes to wrap an emoji inside
// a <code> address or a link's text and the other does not.
//
// Each emoji the lookup knows becomes <tg-emoji emoji-id="…">🔥</tg-emoji>, with
// the character kept inside the tag, so a viewer without Premium (and a bot
// whose owner has none) still sees the plain emoji.
//
// Never touched: anything inside <code>, <pre>, <a> or an existing <tg-emoji>
// (an address, a link's text, an emoji already chosen), and tags and their
// attributes (only the text between tags is read). At most `max` custom emoji in
// one message — Telegram's own ceiling is 100.

const MAX_PER_MESSAGE = 100;
const SKIP_TAGS = new Set(["code", "pre", "a", "tg-emoji"]);
const seg = typeof Intl !== "undefined" && Intl.Segmenter ? new Intl.Segmenter("en", { granularity: "grapheme" }) : null;

/**
 * Pure: `idFor(grapheme, after, null, before)` returns an id or null — `after` is
 * the HTML that follows the emoji and `before` the HTML just ahead of it (an emoji
 * in front of or right after a link means that link's platform; a lookup that
 * does not care ignores them). Unchanged input comes back as the same string.
 */
function premiumize(html, idFor, max = MAX_PER_MESSAGE) {
  if (typeof html !== "string" || !html || !seg || typeof idFor !== "function") return html;
  const parts = html.split(/(<[^>]*>)/);
  const depth = new Map();
  let skipping = 0, used = 0, changed = false;
  for (let i = 0; i < parts.length; i++) {
    const p = parts[i];
    if (!p) continue;
    if (p[0] === "<") {
      const m = /^<\s*(\/)?\s*([a-zA-Z][\w-]*)/.exec(p);
      if (m && SKIP_TAGS.has(m[2].toLowerCase())) {
        const name = m[2].toLowerCase();
        const d = depth.get(name) || 0;
        if (m[1]) { if (d > 0) { depth.set(name, d - 1); skipping--; } }
        else if (!/\/\s*>$/.test(p)) { depth.set(name, d + 1); skipping++; }
      }
      continue;
    }
    if (skipping > 0 || used >= max) continue;
    let out = "";
    let off = 0;
    for (const { segment } of seg.segment(p)) {
      off += segment.length;
      const id = used < max ? idFor(segment, p.slice(off) + parts.slice(i + 1).join(""), null, parts.slice(Math.max(0, i - 8), i).join("") + out) : null;
      if (id) { out += `<tg-emoji emoji-id="${id}">${segment}</tg-emoji>`; used++; changed = true; }
      else out += segment;
    }
    parts[i] = out;
  }
  return changed ? parts.join("") : html;
}

module.exports = { premiumize, MAX_PER_MESSAGE };
