"use strict";
/**
 * One in-process signal for "the board changed". Every write to a Token (a
 * vote from the web, the Mini App or a group button, a bought vote, a round
 * reset, a seed top-up, an admin edit) bumps `version`. The website listens on
 * GET /api/live (Server-Sent Events) and reloads DexRank at once, so it shows
 * the same board the channel pins, in the same second.
 */
const { EventEmitter } = require("events");

const bus = new EventEmitter();
bus.setMaxListeners(0);
let version = 0;
let timer = null;
const COALESCE_MS = 300;

/** Many writes in one burst (a round reset) become ONE push. */
function bump() {
  version += 1;
  if (timer) return;
  timer = setTimeout(() => {
    timer = null;
    bus.emit("board", version);
  }, COALESCE_MS);
  if (timer.unref) timer.unref();
}

function current() {
  return version;
}

function onBoard(fn) {
  bus.on("board", fn);
  return () => bus.off("board", fn);
}

/** Wire the Token schema: any write that can change the board bumps. */
function watchSchema(schema) {
  const queryOps = ["updateOne", "updateMany", "findOneAndUpdate", "findOneAndDelete", "deleteOne", "deleteMany", "replaceOne"];
  schema.post(queryOps, () => bump());
  schema.post("save", () => bump());
  schema.post("insertMany", () => bump());
  schema.post("bulkWrite", () => bump());
}

module.exports = { bump, current, onBoard, watchSchema, COALESCE_MS };
