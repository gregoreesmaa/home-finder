import { promises as fs } from "node:fs";
import * as path from "node:path";
import { NextResponse } from "next/server";
import { loadSevesoAreas, snapshotDir } from "../../../../../lib/server/snapshot";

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
 * GET /api/layers/seveso/areas -> { areas: [{ zone_id, nimi, danger,
 * danger_label, aadress, b, r }] }
 *
 * SEVESO-HOOK (#613): Päästeamet danger-area polygons for drawing
 * danger-class fills on the seveso layer, so scored-inside vs
 * honestly-unknown-outside reads at a glance. Served from the harvest
 * sidecar (seveso/seveso-areas.json, CC BY-NC-ND 4.0 — attributed,
 * unmodified); a missing sidecar is honestly empty (register
 * unharvested), never an error.
 */
export async function GET(): Promise<NextResponse> {
  const dir = snapshotDir();
  const mtimeMs = await fileMtimeMs(path.join(dir, "seveso", "seveso-areas.json"));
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
  const areas = await loadSevesoAreas(dir);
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
