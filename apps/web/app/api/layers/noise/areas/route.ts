import { promises as fs } from "node:fs";
import * as path from "node:path";
import { NextResponse } from "next/server";
import { loadNoiseAreas, snapshotDir } from "../../../../../lib/server/snapshot";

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
 * GET /api/layers/noise/areas -> { areas: [{ noise_id, leg,
 * band_db, b, r }] }
 *
 * NOISE-HOOK (#625): myrakaart Lden/Lnight band polygons for
 * drawing band fills on the noise layer, so modelled loud vs quiet
 * reads at a glance. Served from the harvest sidecar
 * (noise/noise-areas.json — service: Fees none + AccessConstraints
 * NONE, owner decision 2026-09-17); a missing sidecar is honestly
 * empty (myrakaart unharvested), never an error.
 */
export async function GET(): Promise<NextResponse> {
  const dir = snapshotDir();
  const mtimeMs = await fileMtimeMs(path.join(dir, "noise", "noise-areas.json"));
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
  const areas = await loadNoiseAreas(dir);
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
