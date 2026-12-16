import { promises as fs } from "node:fs";
import * as path from "node:path";
import { NextResponse } from "next/server";
import { loadForestAreas, snapshotDir } from "../../../../../lib/server/snapshot";

export const dynamic = "force-dynamic";

const CACHE_CONTROL = "public, max-age=300, stale-while-revalidate=3600";

interface CachedAreas {
  mtimeMs: number | null;
  body: string;
}

const areasCache = new Map<string, CachedAreas>();

async function fileMtimeMs(filePath: string): Promise<number | null> {
  try {
    return (await fs.stat(filePath)).mtimeMs;
  } catch {
    return null;
  }
}

/**
 * GET /api/layers/forest/areas -> { areas: [{ change_id, season,
 * first, second, area_ha, cls, b, r }] }
 *
 * FOREST-HOOK (#624): metsamuutused detected-change polygons for
 * drawing class fills on the forest layer, so the 2024 detected-change
 * warning reads at a glance. Served from the harvest sidecar
 * (forest/forest-areas.json, ETAK avaandmete litsents — attributed);
 * a missing sidecar is honestly empty (metsamuutused unharvested),
 * never an error.
 */
export async function GET(): Promise<NextResponse> {
  const dir = snapshotDir();
  const mtimeMs = await fileMtimeMs(path.join(dir, "forest", "forest-areas.json"));
  const hit = areasCache.get(dir);
  if (hit && hit.mtimeMs === mtimeMs) {
    return new NextResponse(hit.body, {
      status: 200,
      headers: {
        "Content-Type": "application/json",
        "Cache-Control": CACHE_CONTROL,
      },
    });
  }
  const areas = await loadForestAreas(dir);
  const body = JSON.stringify({ areas });
  if (areasCache.size >= 16) areasCache.clear();
  areasCache.set(dir, { mtimeMs, body });
  return new NextResponse(body, {
    status: 200,
    headers: {
      "Content-Type": "application/json",
      "Cache-Control": CACHE_CONTROL,
    },
  });
}
