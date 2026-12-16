import { NextResponse } from "next/server";
import { loadStatelandAreas, snapshotDir } from "../../../../../lib/server/snapshot";

export const dynamic = "force-dynamic";

/**
 * Parse a stateland auction deadline (`DD.MM.YYYY`, `DD.MM.YYYY ...`, or
 * ISO `YYYY-MM-DD`) to end-of-day UTC ms, or null when absent/unparseable.
 */
function parseDeadlineEndMs(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed) return null;
  const est = trimmed.match(/^(\d{1,2})\.(\d{1,2})\.(\d{4})/);
  if (est) {
    const day = Number(est[1]);
    const month = Number(est[2]);
    const year = Number(est[3]);
    const dt = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
    if (
      dt.getUTCFullYear() === year &&
      dt.getUTCMonth() === month - 1 &&
      dt.getUTCDate() === day
    ) {
      return dt.getTime();
    }
    return null;
  }
  const iso = trimmed.match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (iso) {
    const year = Number(iso[1]);
    const month = Number(iso[2]);
    const day = Number(iso[3]);
    const dt = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
    if (
      dt.getUTCFullYear() === year &&
      dt.getUTCMonth() === month - 1 &&
      dt.getUTCDate() === day
    ) {
      return dt.getTime();
    }
    return null;
  }
  const parsed = Date.parse(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

/**
 * GET /api/layers/stateland/areas -> { areas: [{ zone_id, nimi, cls,
 * tunnus, valitseja, deadline, purpose, url, b, r }] }
 *
 * STATELAND-HOOK (#615): KATRI state parcels + active auction parcels
 * for drawing class fills on the stateland layer, so scored-inside vs
 * honestly-unknown-outside reads at a glance. Served from the harvest
 * sidecar (stateland/stateland-areas.json, CC BY 4.0 — attributed); a
 * missing sidecar is honestly empty (register unharvested), never an
 * error. Expired auction rows (deadline in the past) are filtered out
 * at serve time so stale auction flags never linger.
 */
export async function GET(): Promise<NextResponse> {
  const all = await loadStatelandAreas(snapshotDir());
  const nowMs = Date.now();
  const areas = all.filter((a) => {
    if (a.cls !== "auction") return true;
    const endMs = parseDeadlineEndMs(a.deadline);
    if (endMs === null) return true;
    return endMs >= nowMs;
  });
  return NextResponse.json({ areas });
}
