#!/usr/bin/env node
// Where each Dexvra emoji goes in the bot — the map an operator needs to swap
// them in (@dexvraadminbot: open the template or the setting, 😀 Swap emoji,
// paste the Dexvra emoji).
//
//   node scripts/emoji/usage.js            prints it
//   node scripts/emoji/usage.js FILE.txt   writes it
//
// Built from the bot's own sources, not typed out: the public templates'
// defaults (bot/src/templates.js), the icons templates.js marks premium with
// another project's ids, the trending board's built-in rank and chain emoji
// (bot/src/config/premiumEmoji.js, also another project's pack) and its title,
// "just entered" and fallback marks, the tier and chain settings, and the raid
// card's style, and every emoji the trade bot writes in its code. The text is
// for the operator, so it is Indonesian.

const fs = require("fs");
const os = require("os");
const path = require("path");

const ROOT = path.join(__dirname, "..", "..");
process.env.BOT_DATA_DIR = process.env.BOT_DATA_DIR || fs.mkdtempSync(path.join(os.tmpdir(), "dexvra-emoji-usage-"));
const tpl = require(path.join(ROOT, "bot", "src", "templates.js"));
const pe = require(path.join(ROOT, "bot", "src", "config", "premiumEmoji.js"));
const { ALIASES, TRADE_BOT } = require("./emoji");
const MANIFEST = JSON.parse(fs.readFileSync(path.join(ROOT, "public", "brand", "emoji", "manifest.json"), "utf8"));

const strip = (s) => String(s).replace(/️/g, "");
const byId = new Map(MANIFEST.emoji.map((e) => [e.id, e]));
// Several emoji share an upload character (🔥 is the fire icon AND the HOT
// badge; 💎 the Dexvra gem AND the Diamond tier): the FIRST is the icon the
// character stands for, and the later ones are named where they belong.
const byChar = new Map();
for (const e of MANIFEST.emoji) if (!byChar.has(strip(e.emoji))) byChar.set(strip(e.emoji), e);
const pack = (ch) => byChar.get(strip(ch)) || byId.get(ALIASES[strip(ch)]);
const num = (e) => `${String(e.n).padStart(3, "0")} ${e.emoji} ${e.label}`;
const name = (id) => num(byId.get(id));
const textOf = (v) => (typeof v === "string" ? v : (v && v.text) || "");

const L = [];
const h = (s) => { L.push("", s, "-".repeat(Math.min(60, s.length))); };

L.push("DEXVRA PREMIUM EMOJI — DIPAKAI DI MANA", "=".repeat(52), "");
L.push("Cara pasang: buka @dexvraadminbot → template / pengaturannya → 😀 Swap emoji,");
L.push("lalu kirim emoji Dexvra yang sesuai (dari paket Dexvra yang sudah dipublish).");
L.push("Nomor di bawah = nomor file di paket (001_n1.webm, dst).");

h("1. PAPAN TRENDING — masih memakai emoji premium milik proyek lain");
pe.RANK_CHARS.forEach((ch, i) => {
  const had = pe.RANK_IDS[i + 1] ? "premium proyek lain" : "belum ada premium";
  L.push(`  Peringkat ${String(i + 1).padStart(2)} (${ch}, ${had})`.padEnd(48) + `→ ${name(`n${i + 1}`)}`);
});
for (const chain of Object.keys(pe.CHAIN_EMOJI)) L.push(`  Logo chain ${chain} (premium proyek lain)`.padEnd(48) + `→ ${name(`chain-${chain}`)}`);
const board = fs.readFileSync(path.join(ROOT, "bot", "src", "services", "trendingBoard.js"), "utf8");
for (const [c, label] of [["DEFAULT_TITLE_EMOJI", "Judul papan"], ["DEFAULT_NEW_EMOJI", "Penanda baru masuk"], ["FALLBACK_LOGO", "Logo chain cadangan"]]) {
  const m = new RegExp(`const ${c} = "([^"]+)"`).exec(board);
  if (m) L.push(`  ${label} (${m[1]})`.padEnd(48) + `→ ${num(pack(m[1]))}`);
}
L.push("  Logo chain lain (polygon, arbitrum, …): lihat bagian LOGO CHAIN di paket (074–096).");

h("2. IKON POSTINGAN CHANNEL — premium bawaan milik proyek lain");
const src = fs.readFileSync(path.join(ROOT, "bot", "src", "templates.js"), "utf8");
const seen = new Set();
for (const m of src.matchAll(/em\("([^"]+)", E\.([a-zA-Z0-9]+)\)/g)) {
  const key = `${m[1]}|${m[2]}`;
  if (seen.has(key)) continue;
  seen.add(key);
  // ❌ marked with the "cross" id is the X logo in front of a project's X link
  const e = m[1] === "❌" ? byId.get("x") : pack(m[1]);
  const note = m[1] === "❌" ? " (di depan link X proyek: pakai logo X)" : "";
  L.push(`  ${m[1]}  ${note}`.padEnd(48) + `→ ${e ? num(e) : "(belum ada)"}`);
}
L.push("  ❌ di pesan \"alamat tidak valid\" (Mass DM)".padEnd(48) + `→ ${name("cross")}`);

h("3. PENGATURAN DI ADMIN BOT");
L.push("  Tier badges (Channel Posts → Tier badges):");
for (const t of ["diamond", "gold", "platinum", "silver", "bronze", "xpress"]) L.push(`    ${t}`.padEnd(48) + `→ ${name(`tier-${t}`)}`);
L.push("  Liquidity emoji (Channel Posts → Liquidity emoji)".padEnd(48) + `→ ${name("drop")}`);
L.push("  Kartu raid (gaya ikon):");
const card = fs.readFileSync(path.join(ROOT, "bot", "src", "raid", "card.js"), "utf8");
const style = /STYLE_DEFAULT = \[([^\]]*)\]/.exec(card);
const STYLE_LABEL = ["like", "reply", "repost", "crew", "bar penuh", "bar kosong"];
if (style) [...style[1].matchAll(/"([^"]+)"/g)].forEach((m, i) => L.push(`    ${STYLE_LABEL[i] || i} (${m[1]})`.padEnd(48) + `→ ${num(pack(m[1]))}`));

h("4. SEMUA TEMPLATE PUBLIK — emoji yang dipakai dan penggantinya");
const PUBLIC = /^(post_|group_|buybot_|raid_|pump|rank|trending|board|listing_|review|pay_card|massdm_done|massdm_intro|massdm_preview|tier_|liq_|chain_|upsell)/;
for (const k of tpl.keys().filter((x) => PUBLIC.test(x))) {
  const chars = [...new Set((textOf(tpl.baseValue(k)).match(/\p{Extended_Pictographic}️?/gu) || []).map(strip))];
  if (!chars.length) continue;
  const label = (tpl.meta(k) && tpl.meta(k).label) || k;
  L.push(`  ${label} [${k}]`);
  L.push("    " + chars.map((c) => { const e = pack(c); return e ? `${c}→${String(e.n).padStart(3, "0")}` : `${c}→?`; }).join("  "));
}
L.push("");

// The trade bot writes its emoji in code, not in templates: there is nothing to
// swap from the admin bot. Once the pack is published its ids go in the code.
h("5. TRADE BOT — emoji di kode (bukan template admin bot)");
L.push("  Trade bot menulis emojinya langsung di kode, jadi tidak bisa di-swap dari");
L.push("  @dexvraadminbot. Semua sudah ada di pack; setelah pack terbit, id-nya dipasang di kode.");
const TB = path.join(ROOT, "tradebot");
const seg = new Intl.Segmenter("en", { granularity: "grapheme" });
const tbCount = new Map();
for (const f of fs.readdirSync(TB).filter((x) => x.endsWith(".js") && !x.endsWith(".test.js"))) {
  const code = fs.readFileSync(path.join(TB, f), "utf8").replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|\s)\/\/.*$/gm, "$1");
  for (const { segment } of seg.segment(code)) {
    if (!/\p{Extended_Pictographic}/u.test(segment)) continue;
    const c = strip(segment);
    tbCount.set(c, (tbCount.get(c) || 0) + 1);
  }
}
// what the trade bot MEANS: 🟢 🔴 ⚪ are status dots, a chain emoji is its chain's mark
const tbChains = new Map([...fs.readFileSync(path.join(TB, "chains.js"), "utf8")
  .matchAll(/key: '([a-z0-9]+)', name: '[^']+', emoji: '([^']+)'/g)].map((m) => [strip(m[2]), m[1]]));
const tbPack = (c) => (tbChains.has(c) && byId.get(`chain-${tbChains.get(c)}`)) || (TRADE_BOT[c] === null ? null : byId.get(TRADE_BOT[c]) || pack(c));
for (const [c, key] of tbChains) if (!tbCount.has(c)) tbCount.set(c, 0);
const tbRows = [...tbCount].sort((a, b) => b[1] - a[1]);
for (let i = 0; i < tbRows.length; i += 6) {
  L.push("    " + tbRows.slice(i, i + 6).map(([c, n]) => { const e = tbPack(c); return `${c}→${e ? String(e.n).padStart(3, "0") : TRADE_BOT[c] === null ? "polos" : "?"}${n ? ` (${n}×)` : ""}`; }).join("  "));
}
L.push("");
L.push("  Logo chain di trade bot (dicocokkan per chain, bukan per karakter):");
L.push("    " + [...tbChains].map(([c, key]) => `${key} ${c}→${name(`chain-${key}`)}`).join("\n    "));
L.push("  🟢 🔴 ⚪ ⬜ di trade bot = status (ON/OFF, untung/rugi, tidak dipilih), jadi:");
L.push("    " + Object.entries(TRADE_BOT).filter(([, id]) => id).map(([c, id]) => `${c}→${name(id)}`).join("   "));
L.push("  ✖ di trade bot = tombol \"Cancel\" (di pack ✖ adalah logo X), jadi tetap emoji biasa.");
L.push("");

const out = L.join("\n");
if (process.argv[2]) fs.writeFileSync(process.argv[2], out); else process.stdout.write(out);
