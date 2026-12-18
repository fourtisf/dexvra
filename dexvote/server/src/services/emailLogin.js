"use strict";
/**
 * Website accounts by email: who an address IS, and how often it may be mailed.
 *
 * The address itself is never stored: the voter id is an HMAC of the normalised
 * address, and the public name is a masked one (vote banners are public).
 * Normalising folds the usual ways one mailbox makes many addresses (case,
 * +tags, Gmail dots), and throwaway-mail domains are refused: on a voting board
 * one person should stay one voter as far as an email can say.
 */
const crypto = require("crypto");

const DISPOSABLE = new Set(
  ("mailinator.com guerrillamail.com guerrillamail.net sharklasers.com 10minutemail.com tempmail.com temp-mail.org " +
    "yopmail.com trashmail.com getnada.com dispostable.com maildrop.cc throwawaymail.com fakeinbox.com tempmailo.com " +
    "mohmal.com emailondeck.com moakt.com tmpmail.org tmpmail.net mintemail.com mailnesia.com spamgourmet.com " +
    "1secmail.com 1secmail.net 1secmail.org tempail.com burnermail.io mytemp.email inboxkitten.com mail.tm").split(" ")
);

/** → the canonical address, or null when it is not one we accept. */
function normalize(raw) {
  const s = String(raw || "").trim().toLowerCase();
  if (s.length > 254) return null;
  const m = s.match(/^([a-z0-9._%+-]{1,64})@([a-z0-9-]+(?:\.[a-z0-9-]+)+)$/);
  if (!m) return null;
  let [, local, domain] = m;
  if (domain === "googlemail.com") domain = "gmail.com";
  local = local.split("+")[0];
  if (domain === "gmail.com") local = local.replace(/\./g, "");
  if (!local || DISPOSABLE.has(domain)) return null;
  return `${local}@${domain}`;
}

/** "alfapangestu@gmail.com" → "al•••@gmail.com": enough for its owner, not for a stranger. */
function mask(email) {
  const [local, domain] = String(email).split("@");
  return `${local.slice(0, Math.min(2, Math.max(1, local.length - 1)))}•••@${domain}`;
}

/** The voter this address is. Same shape as a Telegram user; the id can never be a Telegram id (those are digits). */
function userOf(email, secret) {
  const id = "em_" + crypto.createHmac("sha256", String(secret)).update(`email:${email}`).digest("hex").slice(0, 24);
  return { id, username: "", first_name: mask(email).split("@")[0] };
}

// One address is mailed at most once a minute and 6 times an hour: the form must not be a way to flood a stranger.
const sent = new Map();
const GAP_MS = 60000;
const HOUR_MAX = 6;
function maySend(email, now = Date.now()) {
  for (const [k, v] of sent) if (v[v.length - 1] < now - 3600000) sent.delete(k);
  const list = (sent.get(email) || []).filter((t) => t > now - 3600000);
  const last = list[list.length - 1] || 0;
  if (now - last < GAP_MS) return { ok: false, wait: Math.ceil((GAP_MS - (now - last)) / 1000) };
  if (list.length >= HOUR_MAX) return { ok: false, wait: Math.ceil((list[0] + 3600000 - now) / 1000) };
  list.push(now);
  sent.set(email, list);
  return { ok: true };
}

/** The mail never left: that try does not count. */
const unsend = (email) => {
  const l = sent.get(email);
  if (l) l.pop();
};

module.exports = { normalize, mask, userOf, maySend, unsend, _reset: () => sent.clear() };
