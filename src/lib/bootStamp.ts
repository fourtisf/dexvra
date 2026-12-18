/**
 * The commit this PROCESS booted on, held for as long as the process lives.
 *
 * ⚠️ WHY THE WEB APP NEEDS ITS OWN STAMP. `npm run deploy` verifies the web app
 * by asking it which build it serves, and the only place that answered was the
 * `build` field of /api/tokens — a route whose first answer after a restart
 * waits up to COLD_WAIT_MS for the market board. So "which commit are you?" was
 * queued behind a market read, the deploy's 8-second read raced that 8-second
 * wait and lost, and the deploy of 16ad246 ended red over a restart that had
 * taken. Giving the read longer (it is 20s now) out-waits the race; it does
 * not remove it. This does: the stamp is taken ONCE, at boot, and /api/version
 * returns it without importing anything that can wait.
 *
 * ⚠️ TAKEN AT BOOT, NOT AT REQUEST TIME — and that is the safety of it. Next
 * loads a route's code from disk the first time the route is asked for. A
 * route nobody but the deploy calls is therefore first loaded AFTER `next
 * build` has replaced the files, so a stamp inlined into that route would make
 * an OLD process report the NEW commit: a green tick over a restart that did
 * not take. `register()` runs when the server starts, so what it records is
 * the build the process really started from.
 *
 * On `globalThis` because a module-level variable is one copy PER BUNDLE: the
 * instrumentation hook and the route are different bundles, and the route
 * would read a stamp nobody wrote (the Pons `quoteUsdSource: null` scar).
 *
 * Pure, and free of `process`: instrumentation.ts is compiled for the edge
 * runtime too, so the caller hands the values in.
 */
export interface BootStamp {
  /** The short commit `npm run build` stamped (NEXT_PUBLIC_BUILD). */
  build: string;
  /** When this process booted (ms). */
  at: number;
}

type Holder = typeof globalThis & { __dexvraBoot?: BootStamp };

/**
 * Record the boot. The FIRST call wins: a second `register()` (dev reloads the
 * hook) must not move the boot time or the commit of a process that is still
 * the same process.
 */
export function markBoot(build: string, at: number = Date.now()): BootStamp {
  const g = globalThis as Holder;
  if (!g.__dexvraBoot) g.__dexvraBoot = { build: String(build), at };
  return g.__dexvraBoot;
}

/** The stamp taken at boot, or null when nothing recorded one. */
export function bootStamp(): BootStamp | null {
  return (globalThis as Holder).__dexvraBoot ?? null;
}

/** For the tests: a process only ever boots once. */
export function _resetBoot(): void {
  delete (globalThis as Holder).__dexvraBoot;
}
