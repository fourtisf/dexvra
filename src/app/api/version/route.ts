import { NextResponse } from "next/server";
import { bootStamp } from "@/lib/bootStamp";

export const dynamic = "force-dynamic";

/**
 * Which commit is this process running? — answered at once, whatever the
 * market is doing.
 *
 * `npm run deploy` reads this after a restart. It imports NOTHING that can
 * wait (no provider, no cache, no store): the answer is the stamp taken at
 * boot (lib/bootStamp.ts), so it is ready the moment the server listens. The
 * `build` field of /api/tokens stays as the deploy's fallback, for a process
 * on a build older than this route.
 *
 * ⚠️ `build` is null, never the value inlined into THIS file, when no boot
 * stamp exists. A route is loaded from disk on first request, so after `next
 * build` an old process would read the NEW commit out of this file and the
 * deploy would print a green tick over a restart that did not take. Null sends
 * the deploy to its fallback instead.
 */
export function GET() {
  const boot = bootStamp();
  return NextResponse.json(
    { ok: boot !== null, build: boot?.build ?? null, bootedAt: boot?.at ?? null },
    { headers: { "cache-control": "no-store" } },
  );
}
