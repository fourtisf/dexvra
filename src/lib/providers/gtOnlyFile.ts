// WHERE the GT-only memory is kept between restarts — the disk half of
// `indexedMarket.exportGtOnly` / `importGtOnly`, alone in its own module so the
// rules about WHAT may be restored stay pure and testable without a file.
//
// `DATA_DIR/gtOnly.json`, beside listings.json: gitignored (the deploy refuses
// a dirty tree), survives `git pull`, lives only on the server. Written then
// renamed, so a crash mid-write leaves the previous file rather than half a one.
//
// Relative imports with extensions — node:test resolves this file.
import { promises as fs } from "node:fs";
import path from "node:path";
import { exportGtOnly, importGtOnly } from "./indexedMarket.ts";

const DATA_DIR = process.env.DATA_DIR || path.join(process.cwd(), "data");
export const GT_ONLY_FILE = path.join(DATA_DIR, "gtOnly.json");

// One load per PROCESS, not per bundle (Next builds a bundle per route — the
// rule lastGood.ts states about its memory).
const g = globalThis as { __dexvraGtOnlyFile?: { loaded: Promise<number> | null; saving: boolean; seq: number } };
const state = g.__dexvraGtOnlyFile ?? (g.__dexvraGtOnlyFile = { loaded: null, saving: false, seq: 0 });

/**
 * Read the file back, ONCE per process. Resolves to how many tokens came back.
 *
 * ⚠️ NEVER THROWS AND NEVER BLOCKS A BOARD. A missing file is a first run; an
 * unreadable one is said once and ignored — this is a cache, and the cost of
 * losing it is one or two cycles of the old behaviour, which is not worth one
 * failed render. (`everListed` in the bot is the opposite case: a LEDGER, where
 * "unreadable" must never be read as "empty".)
 */
export function restoreGtOnly(file = GT_ONLY_FILE, log: (msg: string) => void = console.log): Promise<number> {
  if (state.loaded) return state.loaded;
  state.loaded = (async () => {
    let raw: string;
    try {
      raw = await fs.readFile(file, "utf8");
    } catch (err) {
      if ((err as NodeJS.ErrnoException)?.code !== "ENOENT")
        log(`[market] gt-only: could not read ${path.basename(file)} (${(err as Error).message}) — starting without it; it is re-learnt within a cycle or two`);
      return 0;
    }
    try {
      const n = importGtOnly(JSON.parse(raw));
      if (n) log(`[market] gt-only: restored ${n} token(s) GeckoTerminal alone carries from the last run — they are asked about first, from the first cycle`);
      return n;
    } catch (err) {
      log(`[market] gt-only: ${path.basename(file)} is not readable JSON (${(err as Error).message}) — ignored`);
      return 0;
    }
  })();
  return state.loaded;
}

/**
 * Write what the process knows. Fire-and-forget from the board cycle: one
 * writer at a time (a cycle that overlaps a slow disk skips, the next one
 * writes), and a failed write costs nothing but the next restart's head start.
 */
export async function saveGtOnly(file = GT_ONLY_FILE, log: (msg: string) => void = console.warn): Promise<boolean> {
  if (state.saving) return false;
  state.saving = true;
  try {
    const snap = exportGtOnly();
    await fs.mkdir(path.dirname(file), { recursive: true });
    const tmp = `${file}.${process.pid}.${state.seq++}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(snap), "utf8");
    await fs.rename(tmp, file);
    return true;
  } catch (err) {
    log(`[market] gt-only: could not save ${path.basename(file)} — ${(err as Error).message}`);
    return false;
  } finally {
    state.saving = false;
  }
}

/** Test seam — "once per process" must not leak between tests. */
export function _resetGtOnlyFile(): void {
  state.loaded = null;
  state.saving = false;
}
