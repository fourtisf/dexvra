"use strict";
const crypto = require("crypto");
const mongoose = require("mongoose");

const BASE = process.env.TEST_MONGO_URI || "mongodb://127.0.0.1:27017";

async function connectTestDb(name) {
  const uri = `${BASE.replace(/\/+$/, "")}/dexvote_test_${name}?directConnection=true`;
  await mongoose.connect(uri, { serverSelectionTimeoutMS: 4000 });
  await mongoose.connection.dropDatabase();
  await Promise.all(Object.values(require("../src/models")).map((m) => m.syncIndexes()));
}
async function closeTestDb() {
  await mongoose.connection.dropDatabase().catch(() => {});
  await mongoose.disconnect();
}

/** Build a valid Mini App initData string for `user`, signed with botToken. */
function makeInitData(user, botToken, authDate = Math.floor(Date.now() / 1000)) {
  const params = new URLSearchParams();
  params.set("auth_date", String(authDate));
  params.set("query_id", "AAH");
  params.set("user", JSON.stringify(user));
  const dataCheck = [...params.entries()].map(([k, v]) => `${k}=${v}`).sort().join("\n");
  const secret = crypto.createHmac("sha256", "WebAppData").update(botToken).digest();
  params.set("hash", crypto.createHmac("sha256", secret).update(dataCheck).digest("hex"));
  return params.toString();
}

function makeWidget(user, botToken, authDate = Math.floor(Date.now() / 1000)) {
  const data = { id: String(user.id), first_name: user.first_name || "A", username: user.username || "", auth_date: String(authDate) };
  const dataCheck = Object.keys(data).filter((k) => data[k] !== "").sort().map((k) => `${k}=${data[k]}`).join("\n");
  const secret = crypto.createHash("sha256").update(botToken).digest();
  return { ...data, hash: crypto.createHmac("sha256", secret).update(dataCheck).digest("hex") };
}

/** A DexScreener lookup stub: address → meta. */
function fakeLookup(table) {
  return async (address) => table[address] || null;
}

module.exports = { connectTestDb, closeTestDb, makeInitData, makeWidget, fakeLookup };
