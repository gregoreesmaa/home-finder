// Raster-build stage of the aggregate view (#830).
//
// The aggregate route used to rebuild every layer's scored field (EDT
// splat over ~23k cells) inside the same useMemo as the combine, so
// every checkbox/slider tick re-ran ~115 EDT builds (~113 ms) plus the
// combine (~29 ms) on the main thread. This module isolates the
// feeds+grid-dependent stage as a pure function so the page can memo
// it on [feeds, grid] and re-run only the cheap combine on weight
// edits. Math is unchanged: the exact loop the page inlined before.

import { buildScoredField } from "./distanceField";
import {
  STANDARD_UNKNOWN,
  standardFromScoredField,
  type StandardRaster,
} from "./standardRaster";
import {
  combineStandardRasters,
  type AggregateField,
  type AggregateInput,
  type CombineMode,
} from "./aggregateRaster";
import { effectiveWeight } from "./aggregateWeights";
import { bonusSpecFor, radiusKmFor, type BBoxLike, type LayerId } from "./layers";

/** Minimal feed shape the build stage needs (page feeds have more). */
export interface AggregateFeed {
  id: LayerId;
  points?: { lon: number; lat: number; a?: number; t?: number; trips?: number }[];
  /** Optional prebuilt window raster (e.g. from /api/layers/[layer]/window). */
  raster?: StandardRaster;
}

/**
 * Cap per-cell point density for additive point kernels (`area`, `sparse`,
 * `trips`) so OSM hyper-mapping bursts in a single block cannot blow up
 * Gaussian splat sums. Buckets points into ~`cellMeters` lon/lat cells
 * (at Tallinn latitude ~59.4°N) and keeps at most `maxPerCell` points per
 * cell, preferring highest `.a` or `.trips` (or `.t`) when present.
 */
export function capPointDensity<
  T extends { lon: number; lat: number; a?: number; t?: number; trips?: number },
>(points: T[], cellMeters = 100, maxPerCell = 3): T[] {
  if (maxPerCell <= 0) return [];
  if (points.length <= maxPerCell || !(cellMeters > 0)) return points;
  const dLat = cellMeters / 110574;
  const dLon = cellMeters / (111320 * Math.cos((59.4 * Math.PI) / 180));
  const buckets = new Map<string, T[]>();
  for (const p of points) {
    const key = `${Math.floor(p.lat / dLat)}:${Math.floor(p.lon / dLon)}`;
    let list = buckets.get(key);
    if (!list) {
      list = [];
      buckets.set(key, list);
    }
    list.push(p);
  }
  const out: T[] = [];
  const scoreOf = (p: T): number => p.a ?? p.trips ?? p.t ?? 0;
  for (const list of buckets.values()) {
    if (list.length <= maxPerCell) {
      for (const p of list) out.push(p);
    } else {
      list.sort((x, y) => scoreOf(y) - scoreOf(x));
      for (let i = 0; i < maxPerCell; i++) out.push(list[i]);
    }
  }
  return out;
}

/** One built raster paired with its layer, in feed order. */
export interface BuiltRaster {
  id: LayerId;
  raster: StandardRaster;
}

function pointInFlatRing(
  lon: number,
  lat: number,
  rx: Float64Array,
  ry: Float64Array,
  len: number,
): boolean {
  let inside = false;
  let xj = rx[len - 1];
  let yj = ry[len - 1];
  for (let i = 0; i < len; i++) {
    const xi = rx[i];
    const yi = ry[i];
    if (yi > lat !== yj > lat && lon < ((xj - xi) * (lat - yi)) / (yj - yi) + xi) {
      inside = !inside;
    }
    xj = xi;
    yj = yi;
  }
  return inside;
}

/**
 * Rasterize polygon rings (`[lon, lat]` pairs) with per-ring goodness scores
 * onto `grid`. Each cell starts at `outsideScore` (clamped 0..100 or
 * `STANDARD_UNKNOWN`), and cells inside a ring are combined via `Math.min`
 * (hazards: noise, seveso, floodzone) or `Math.max` (positive zones: forest,
 * commute sheds). Each ring's `[minlon, minlat, maxlon, maxlat]` bbox is
 * pre-computed so grid cells outside the ring's bbox are skipped directly.
 */
export function rasterizePolygonAreas(
  areas: Array<{ ring: [number, number][]; score: number }>,
  grid: { cols: number; rows: number; bbox: BBoxLike },
  outsideScore: number,
  combine: "min" | "max" = "min",
): StandardRaster {
  const { cols, rows, bbox } = grid;
  const n = Math.max(0, cols * rows);
  const fillVal =
    outsideScore === STANDARD_UNKNOWN || !Number.isFinite(outsideScore)
      ? STANDARD_UNKNOWN
      : Math.max(0, Math.min(100, Math.round(outsideScore)));
  const bytes = new Uint8Array(n).fill(fillVal);

  if (cols <= 0 || rows <= 0 || areas.length === 0) {
    return { cols, rows, bbox: { ...bbox }, step_m: null, bytes };
  }

  const spanLon = bbox.maxlon - bbox.minlon;
  const spanLat = bbox.maxlat - bbox.minlat;
  if (!(spanLon > 0) || !(spanLat > 0)) {
    return { cols, rows, bbox: { ...bbox }, step_m: null, bytes };
  }

  const invSpanLon = cols > 1 ? (cols - 1) / spanLon : 0;
  const invSpanLat = rows > 1 ? (rows - 1) / spanLat : 0;
  const stepLon = cols > 1 ? spanLon / (cols - 1) : 0;
  const stepLat = rows > 1 ? spanLat / (rows - 1) : 0;
  const midLon = (bbox.minlon + bbox.maxlon) / 2;
  const midLat = (bbox.minlat + bbox.maxlat) / 2;
  const isMin = combine === "min";

  // Reusable flat ring coordinate buffers to avoid per-polygon allocations
  // and nested [lon, lat] dereferencing in the ray-casting inner loop.
  let rx = new Float64Array(64);
  let ry = new Float64Array(64);

  for (let a = 0; a < areas.length; a++) {
    const area = areas[a];
    if (!Number.isFinite(area.score)) continue;
    const ring = area.ring;
    if (!ring || ring.length < 3) continue;

    const rLen = ring.length;
    if (rLen > rx.length) {
      let cap = rx.length;
      while (cap < rLen) cap *= 2;
      rx = new Float64Array(cap);
      ry = new Float64Array(cap);
    }

    let rMinLon = Infinity;
    let rMinLat = Infinity;
    let rMaxLon = -Infinity;
    let rMaxLat = -Infinity;
    let validRing = true;
    for (let i = 0; i < rLen; i++) {
      const pt = ring[i];
      const lon = pt[0];
      const lat = pt[1];
      if (!Number.isFinite(lon) || !Number.isFinite(lat)) {
        validRing = false;
        break;
      }
      rx[i] = lon;
      ry[i] = lat;
      if (lon < rMinLon) rMinLon = lon;
      if (lon > rMaxLon) rMaxLon = lon;
      if (lat < rMinLat) rMinLat = lat;
      if (lat > rMaxLat) rMaxLat = lat;
    }
    if (!validRing) continue;
    if (
      rMaxLon < bbox.minlon ||
      rMinLon > bbox.maxlon ||
      rMaxLat < bbox.minlat ||
      rMinLat > bbox.maxlat
    ) {
      continue;
    }

    const score = Math.max(0, Math.min(100, Math.round(area.score)));

    const ix0 =
      cols > 1 ? Math.max(0, Math.floor((rMinLon - bbox.minlon) * invSpanLon)) : 0;
    const ix1 =
      cols > 1
        ? Math.min(cols - 1, Math.ceil((rMaxLon - bbox.minlon) * invSpanLon))
        : 0;
    const iy0 =
      rows > 1 ? Math.max(0, Math.floor((rMinLat - bbox.minlat) * invSpanLat)) : 0;
    const iy1 =
      rows > 1
        ? Math.min(rows - 1, Math.ceil((rMaxLat - bbox.minlat) * invSpanLat))
        : 0;

    for (let iy = iy0; iy <= iy1; iy++) {
      const lat = rows > 1 ? bbox.minlat + iy * stepLat : midLat;
      if (lat < rMinLat || lat > rMaxLat) continue;
      const rowOffset = iy * cols;
      for (let ix = ix0; ix <= ix1; ix++) {
        const idx = rowOffset + ix;
        const cur = bytes[idx];
        if (cur !== STANDARD_UNKNOWN) {
          if (isMin ? cur <= score : cur >= score) continue;
        }
        const lon = cols > 1 ? bbox.minlon + ix * stepLon : midLon;
        if (lon < rMinLon || lon > rMaxLon) continue;
        if (pointInFlatRing(lon, lat, rx, ry, rLen)) {
          bytes[idx] = score;
        }
      }
    }
  }

  return { cols, rows, bbox: { ...bbox }, step_m: null, bytes };
}

const BBOX_MATCH_EPS = 1e-9;

/**
 * Nearest-neighbor resample of a standard raster onto `grid`, preserving
 * `STANDARD_UNKNOWN` (255) with strict nodata honesty — never interpolating
 * across unknown cells or outside the source bbox.
 */
export function resampleStandardRaster(
  src: StandardRaster,
  grid: { cols: number; rows: number; bbox: BBoxLike },
): StandardRaster {
  if (
    src.cols === grid.cols &&
    src.rows === grid.rows &&
    Math.abs(src.bbox.minlon - grid.bbox.minlon) <= BBOX_MATCH_EPS &&
    Math.abs(src.bbox.minlat - grid.bbox.minlat) <= BBOX_MATCH_EPS &&
    Math.abs(src.bbox.maxlon - grid.bbox.maxlon) <= BBOX_MATCH_EPS &&
    Math.abs(src.bbox.maxlat - grid.bbox.maxlat) <= BBOX_MATCH_EPS
  ) {
    return src;
  }
  const { cols, rows, bbox } = grid;
  const bytes = new Uint8Array(cols * rows).fill(STANDARD_UNKNOWN);
  if (src.cols <= 0 || src.rows <= 0 || cols <= 0 || rows <= 0) {
    return { cols, rows, bbox: { ...bbox }, step_m: null, bytes };
  }
  const srcSpanLon = src.bbox.maxlon - src.bbox.minlon;
  const srcSpanLat = src.bbox.maxlat - src.bbox.minlat;
  const dstSpanLon = bbox.maxlon - bbox.minlon;
  const dstSpanLat = bbox.maxlat - bbox.minlat;
  const eps = 1e-12;

  // Precompute column index map once before the row loop (-1 = outside src lon bbox).
  const srcX = new Int32Array(cols);
  const srcColsM1 = src.cols - 1;
  const dstColsM1 = cols - 1;
  const minSrcLon = src.bbox.minlon - eps;
  const maxSrcLon = src.bbox.maxlon + eps;
  const midDstLon = (bbox.minlon + bbox.maxlon) / 2;
  const hasSrcLonSpan = src.cols > 1 && srcSpanLon > 0;
  let validIxStart = cols;
  let validIxEnd = -1;
  for (let ix = 0; ix < cols; ix++) {
    const lon = cols > 1 ? bbox.minlon + (ix / dstColsM1) * dstSpanLon : midDstLon;
    if (lon < minSrcLon || lon > maxSrcLon) {
      srcX[ix] = -1;
      continue;
    }
    const gx = hasSrcLonSpan ? ((lon - src.bbox.minlon) / srcSpanLon) * srcColsM1 : 0;
    const sx = Math.round(gx);
    srcX[ix] = sx < 0 ? 0 : sx > srcColsM1 ? srcColsM1 : sx;
    if (ix < validIxStart) validIxStart = ix;
    if (ix > validIxEnd) validIxEnd = ix;
  }
  if (validIxStart > validIxEnd) {
    return { cols, rows, bbox: { ...bbox }, step_m: null, bytes };
  }

  const srcBytes = src.bytes;
  const srcCols = src.cols;
  const srcRowsM1 = src.rows - 1;
  const dstRowsM1 = rows - 1;
  const minSrcLat = src.bbox.minlat - eps;
  const maxSrcLat = src.bbox.maxlat + eps;
  const midDstLat = (bbox.minlat + bbox.maxlat) / 2;
  const hasSrcLatSpan = src.rows > 1 && srcSpanLat > 0;

  for (let iy = 0; iy < rows; iy++) {
    const lat = rows > 1 ? bbox.minlat + (iy / dstRowsM1) * dstSpanLat : midDstLat;
    if (lat < minSrcLat || lat > maxSrcLat) continue;
    const gy = hasSrcLatSpan ? ((lat - src.bbox.minlat) / srcSpanLat) * srcRowsM1 : 0;
    const syRaw = Math.round(gy);
    const sy = syRaw < 0 ? 0 : syRaw > srcRowsM1 ? srcRowsM1 : syRaw;
    const srcRowOffset = sy * srcCols;
    const dstRowOffset = iy * cols;
    for (let ix = validIxStart; ix <= validIxEnd; ix++) {
      const sx = srcX[ix];
      if (sx >= 0) {
        bytes[dstRowOffset + ix] = srcBytes[srcRowOffset + sx];
      }
    }
  }
  return { cols, rows, bbox: { ...bbox }, step_m: null, bytes };
}

/**
 * Build one standard raster per feed with usable data. Feeds carrying a
 * prebuilt `raster` are resampled onto `grid` directly; otherwise points
 * are splatted via `buildScoredField`. Feeds with no known cells / finite
 * points are skipped (nodata honesty: never faked in). Depends only on
 * feeds + grid — never on weights or mode.
 */
export function buildStandardRasters(
  feeds: AggregateFeed[],
  grid: { cols: number; rows: number; bbox: BBoxLike },
): BuiltRaster[] {
  const out: BuiltRaster[] = [];
  for (const f of feeds) {
    if (f.raster) {
      const resampled = resampleStandardRaster(f.raster, grid);
      let hasKnown = false;
      for (let i = 0; i < resampled.bytes.length; i++) {
        if (resampled.bytes[i] !== STANDARD_UNKNOWN) {
          hasKnown = true;
          break;
        }
      }
      if (hasKnown) {
        out.push({ id: f.id, raster: resampled });
      }
      continue;
    }
    const valid = (f.points ?? []).filter(
      (p) => Number.isFinite(p.lon) && Number.isFinite(p.lat),
    );
    if (valid.length === 0) continue;
    const spec = bonusSpecFor(f.id);
    const capped =
      spec.kind === "area" || spec.kind === "sparse" || spec.kind === "trips"
        ? capPointDensity(valid, 100, 3)
        : valid;
    const scored = buildScoredField(
      capped,
      grid.bbox,
      grid.cols,
      grid.rows,
      radiusKmFor(f.id),
      spec,
    );
    out.push({ id: f.id, raster: standardFromScoredField(scored) });
  }
  return out;
}

/**
 * Pair built rasters with their effective (layer x category) weights.
 * Zero-weight entries are kept: combineStandardRasters excludes them,
 * same as the old inline path.
 */
export function toCombineInputs(
  built: BuiltRaster[],
  weights: Record<string, number>,
  multipliers: Record<string, number>,
): AggregateInput[] {
  return built.map((b) => ({
    raster: b.raster,
    weight: effectiveWeight(b.id, weights, multipliers),
  }));
}

/**
 * Weight/mode-only recompute over cached rasters: the per-tick path.
 * Pure so tests can lock the pipeline output for every mode.
 */
export function recombineCached(
  built: BuiltRaster[],
  grid: { cols: number; rows: number; bbox: BBoxLike },
  weights: Record<string, number>,
  multipliers: Record<string, number>,
  mode: CombineMode,
): AggregateField | null {
  if (built.length === 0) return null;
  const inputs = toCombineInputs(built, weights, multipliers);
  if (inputs.length === 0) return null;
  return combineStandardRasters(inputs, grid, mode);
}

/**
 * Explain WHY a cell scored the way it did: returns the top `topN`
 * highest-scoring strengths (score >= 60) and lowest-scoring weaknesses
 * (score <= 45) among active known layers at (lon, lat), ranked by
 * weighted impact. Returns null when no active layer covers (lon, lat).
 */
export function explainAggregateCell(
  built: BuiltRaster[],
  titles: Record<string, string>,
  weights: Record<string, number>,
  multipliers: Record<string, number>,
  lon: number,
  lat: number,
  topN = 3,
): {
  strengths: { id: LayerId; title: string; score: number; weight: number }[];
  weaknesses: { id: LayerId; title: string; score: number; weight: number }[];
} | null {
  if (built.length === 0 || !Number.isFinite(lon) || !Number.isFinite(lat)) {
    return null;
  }
  type Candidate = {
    id: LayerId;
    title: string;
    score: number;
    weight: number;
    impact: number;
  };
  const strengthCandidates: Candidate[] = [];
  const weaknessCandidates: Candidate[] = [];
  let knownCount = 0;

  for (const b of built) {
    const weight = effectiveWeight(b.id, weights, multipliers);
    if (!(weight > 0)) continue;
    const { cols, rows, bbox, bytes } = b.raster;
    if (cols <= 0 || rows <= 0) continue;
    const gx =
      cols > 1
        ? ((lon - bbox.minlon) / (bbox.maxlon - bbox.minlon)) * (cols - 1)
        : 0;
    const gy =
      rows > 1
        ? ((lat - bbox.minlat) / (bbox.maxlat - bbox.minlat)) * (rows - 1)
        : 0;
    if (!Number.isFinite(gx) || !Number.isFinite(gy)) continue;
    const ix = Math.round(gx);
    const iy = Math.round(gy);
    if (ix < 0 || iy < 0 || ix >= cols || iy >= rows) continue;
    const score = bytes[iy * cols + ix];
    if (score === STANDARD_UNKNOWN) continue;
    knownCount++;
    const title = titles[b.id] ?? b.id;
    if (score >= 60) {
      strengthCandidates.push({
        id: b.id,
        title,
        score,
        weight,
        impact: weight * (score - 50),
      });
    } else if (score <= 45) {
      weaknessCandidates.push({
        id: b.id,
        title,
        score,
        weight,
        impact: weight * (50 - score),
      });
    }
  }

  if (knownCount === 0) return null;

  strengthCandidates.sort(
    (a, b) =>
      b.impact - a.impact ||
      b.score - a.score ||
      b.weight - a.weight ||
      a.id.localeCompare(b.id),
  );
  weaknessCandidates.sort(
    (a, b) =>
      b.impact - a.impact ||
      a.score - b.score ||
      b.weight - a.weight ||
      a.id.localeCompare(b.id),
  );

  const limit = Math.max(0, Math.floor(topN));
  return {
    strengths: strengthCandidates
      .slice(0, limit)
      .map(({ id, title, score, weight }) => ({ id, title, score, weight })),
    weaknesses: weaknessCandidates
      .slice(0, limit)
      .map(({ id, title, score, weight }) => ({ id, title, score, weight })),
  };
}
