import { NextResponse } from "next/server";
import { isDelayArea, type DelayArea } from "../../../../../lib/layers_p4_delay";
import { fetchPoleTable } from "../../../../../lib/server/livecache";
import { loadDelayAreas, snapshotDir } from "../../../../../lib/server/snapshot";

export const dynamic = "force-dynamic";

/**
 * GET /api/layers/delay/areas -> { areas: [{ corridor, factors,
 * ns, rep, b, r }], source: "pole" | "snapshot" }
 *
 * DELAY-HOOK (#629): typical-delay corridor bands for painting
 * factor fills on the five delay layers, so the Tuesday pattern
 * reads at a glance. Reads the live Pole table (`delay`) first and
 * falls back to the local harvest sidecar (`delay/delay-corridors.json`,
 * Tallinna Linnavalitsus GPS + TLT GTFS vintage — attributed); a
 * missing sidecar is honestly empty (sampler unrun), never an error.
 */
export async function GET(): Promise<NextResponse> {
  const pole = await fetchPoleTable("delay");
  if (pole && Array.isArray(pole.table.areas)) {
    const poleAreas: DelayArea[] = (pole.table.areas as unknown[]).filter(isDelayArea);
    if (poleAreas.length > 0) {
      return NextResponse.json({ areas: poleAreas, source: "pole" });
    }
  }
  const areas = await loadDelayAreas(snapshotDir());
  return NextResponse.json({ areas, source: "snapshot" });
}
