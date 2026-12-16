import { NextResponse } from "next/server";
import { loadKpoAreas, snapshotDir } from "../../../../../lib/server/snapshot";

export const dynamic = "force-dynamic";

function parseOptionalBBox(
  url: URL,
): { minlon: number; minlat: number; maxlon: number; maxlat: number } | null {
  const keys = ["minlon", "minlat", "maxlon", "maxlat"] as const;
  const raw = keys.map((k) => url.searchParams.get(k));
  if (raw.some((v) => v === null || v === "")) return null;
  const nums = raw.map(Number);
  if (!nums.every(Number.isFinite)) return null;
  const [minlon, minlat, maxlon, maxlat] = nums;
  if (minlon >= maxlon || minlat >= maxlat) return null;
  return { minlon, minlat, maxlon, maxlat };
}

/**
 * GET /api/layers/kpo/areas[?minlon&minlat&maxlon&maxlat] -> { areas: [{ family, nimi,
 * voond, reegel, b, r }] }
 *
 * KPO-HOOK (#626): KMA restriction-zone polygons for
 * drawing ban/conditioned fills on the kpo layer, so build limits
 * read at a glance. Served from the harvest sidecar
 * (kpo/kpo-areas.json, CC-BY 4.0 — attributed, parcel windows, never
 * the whole county); a missing sidecar is honestly
 * empty (KMA unharvested), never an error. Optional bbox params
 * filter areas whose `b` bbox intersects the requested viewport.
 */
export async function GET(request: Request): Promise<NextResponse> {
  const areas = await loadKpoAreas(snapshotDir());
  const bbox = parseOptionalBBox(new URL(request.url));
  const filtered = bbox
    ? areas.filter(
        (a) =>
          a.b[2] >= bbox.minlon &&
          a.b[0] <= bbox.maxlon &&
          a.b[3] >= bbox.minlat &&
          a.b[1] <= bbox.maxlat,
      )
    : areas;
  return NextResponse.json({ areas: filtered });
}
