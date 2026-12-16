// Nearest-feature distance field for proximity parameters (parameters3.md
// prescribes ST_Distance for these): value(x) = 100·e^(−d/σ), the same
// exponential falloff the scoring pipeline uses, so map colors and scores
// agree. Unlike density splatting this cannot saturate — one nearest
// feature means block-level gradients even in feature-dense cities.
//
// Distances are EXACT (Felzenszwalb–Huttenlocher squared EDT, O(cells)) on
// a grid with square-in-km cells, so equirectangular anisotropy never
// enters. Empty input leaves +Inf everywhere: transparent, never faked.

import { stopMode, type BBoxLike, type BonusSpec } from "./layers";
// OOKLA-HOOK (#489): nearest-tile join for the tileband branch (the
// module owns the tile payload tags; this import is values-only one
// way — layers_p4_ookla imports ./layers as types, so no cycle).
import { ooklaDirectField } from "./layers_p4_ookla";
// 807-HOOK (#807): membership-zone grid builder + Zone type (zones807.ts owns the shapes).
import { buildZoneField, type Zone } from "./zones807";
import { colorForValue } from "./valueScale";
import { splatValues, splatWeights } from "./valueGrid";

export interface DistanceField {
  cols: number;
  rows: number;
  bbox: BBoxLike;
  /** Nearest-feature km per node; +Inf where nothing is known. */
  distKm: Float64Array;
}

const INF = Number.POSITIVE_INFINITY;
const EMPTY_DIST_KM = new Float64Array(0);

/**
 * 1D squared Euclidean distance transform (Felzenszwalb & Huttenlocher),
 * generalized to uniform spacing `step` (km per index) so anisotropic
 * grids stay exact: sample positions are h[q] = q·step.
 * Uses caller-supplied scratch buffers so every row/column pass allocates zero memory.
 */
function edt1d(
  f: Float64Array,
  n: number,
  stride: number,
  offset: number,
  out: Float64Array,
  step: number,
  hBuf: Float64Array,
  gBuf: Float64Array,
  gh2Buf: Float64Array,
  vBuf: Int32Array,
  zBuf: Float64Array,
): void {
  // Lower envelope over FINITE samples only (+Inf parabolas never win, and
  // keeping them poisons the intersection tests with NaN). Positions are
  // in km so anisotropic grids stay exact.
  let m = 0;
  for (let i = 0, pos = offset; i < n; i++, pos += stride) {
    const val = f[pos];
    if (val !== INF) {
      const h = i * step;
      hBuf[m] = h;
      gBuf[m] = val;
      gh2Buf[m] = val + h * h;
      m++;
    }
  }
  if (m === 0) {
    for (let i = 0, pos = offset; i < n; i++, pos += stride) {
      out[pos] = INF;
    }
    return;
  }
  let k = 0;
  vBuf[0] = 0;
  zBuf[0] = -INF;
  zBuf[1] = INF;
  for (let j = 1; j < m; j++) {
    const hj = hBuf[j];
    const gh2j = gh2Buf[j];
    let vk = vBuf[k];
    let s = (gh2j - gh2Buf[vk]) / (2 * (hj - hBuf[vk]));
    while (s <= zBuf[k]) {
      k--;
      vk = vBuf[k];
      s = (gh2j - gh2Buf[vk]) / (2 * (hj - hBuf[vk]));
    }
    k++;
    vBuf[k] = j;
    zBuf[k] = s;
    zBuf[k + 1] = INF;
  }
  k = 0;
  for (let q = 0, pos = offset; q < n; q++, pos += stride) {
    const x = q * step;
    while (zBuf[k + 1] < x) k++;
    const vk = vBuf[k];
    const dx = x - hBuf[vk];
    out[pos] = dx * dx + gBuf[vk];
  }
}

export function buildDistanceField(
  points: { lon: number; lat: number }[],
  bbox: BBoxLike,
  cols: number,
  rows: number,
): DistanceField {
  const n = cols * rows;
  const f = new Float64Array(n).fill(INF);
  if (points.length === 0 || cols <= 0 || rows <= 0) {
    return { cols, rows, bbox, distKm: f };
  }
  const spanLon = bbox.maxlon - bbox.minlon;
  const spanLat = bbox.maxlat - bbox.minlat;
  const invSpanLon = spanLon !== 0 ? (cols - 1) / spanLon : 0;
  const invSpanLat = spanLat !== 0 ? (rows - 1) / spanLat : 0;
  const minLon = bbox.minlon;
  const minLat = bbox.minlat;

  let anyHit = false;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (!Number.isFinite(p.lon) || !Number.isFinite(p.lat)) continue;
    const ix = Math.round((p.lon - minLon) * invSpanLon);
    const iy = Math.round((p.lat - minLat) * invSpanLat);
    if (ix < 0 || iy < 0 || ix >= cols || iy >= rows) continue;
    f[iy * cols + ix] = 0;
    anyHit = true;
  }
  if (!anyHit) {
    return { cols, rows, bbox, distKm: f };
  }

  const midLat = ((bbox.minlat + bbox.maxlat) / 2) * (Math.PI / 180);
  // Fencepost: n nodes span n−1 intervals.
  const kmPerCellX = (cols > 1 ? (spanLon * 111.32 * Math.cos(midLat)) / (cols - 1) : 0) || 1;
  const kmPerCellY = (rows > 1 ? (spanLat * 110.57) / (rows - 1) : 0) || 1;

  // Separable exact transform: columns in row-km, then rows in column-km.
  // Reuse `f` for the second pass and take sqrt in-place (2 grid buffers instead of 4).
  const maxDim = Math.max(cols, rows);
  const hBuf = new Float64Array(maxDim);
  const gBuf = new Float64Array(maxDim);
  const gh2Buf = new Float64Array(maxDim);
  const vBuf = new Int32Array(maxDim);
  const zBuf = new Float64Array(maxDim + 1);
  const tmp = new Float64Array(n);

  for (let ix = 0; ix < cols; ix++) {
    edt1d(f, rows, cols, ix, tmp, kmPerCellY, hBuf, gBuf, gh2Buf, vBuf, zBuf);
  }
  for (let iy = 0; iy < rows; iy++) {
    edt1d(tmp, cols, 1, iy * cols, f, kmPerCellX, hBuf, gBuf, gh2Buf, vBuf, zBuf);
  }
  for (let k = 0; k < n; k++) {
    const sq = f[k];
    f[k] = sq === INF ? INF : Math.sqrt(sq);
  }
  return { cols, rows, bbox, distKm: f };
}

/**
 * Agglomeration bonus: nearest-distance base stays honest (a lone feature
 * peaks exactly as scored), while clusters earn extra — park count, transit
 * stop count + mode mix, school subtype ladder. Always capped, so the
 * combined score never exceeds 100.
 */
export interface ScoredPoint {
  lon: number;
  lat: number;
  tags?: Record<string, string>;
  /** Weekday departures for the "trips" score; absent means unknown. */
  t?: number;
  /** Hectares for the "area" score (parks); absent means no area. */
  a?: number;
  /**
   * Coarse quality band for the "qbands" score (TERVISE-HOOK #494);
   * absent means quality NULL.
   */
  q?: number;
}

export interface ScoredField {
  field: DistanceField;
  /** Bonus per node (same geometry as field). */
  bonus: Float64Array;
  sigmaKm: number;
  /** Direct per-node score (NaN = unknown) for direct kinds (area/sparse/trips/avoid/quiet/cover/bands/qbands/dbands); else null. */
  direct: Float64Array | null;
}

/** A class counts as "nearby" past half a kernel — robust to tails. */
const PRESENT = 0.5;

function classSplats(
  points: ScoredPoint[],
  pick: (p: ScoredPoint) => string | null,
  bbox: BBoxLike,
  cols: number,
  rows: number,
  sigmaKm: number,
): Map<string, Float64Array> {
  const byClass = new Map<string, ScoredPoint[]>();
  for (const p of points) {
    const c = pick(p);
    if (c === null) continue;
    const list = byClass.get(c);
    if (list) list.push(p);
    else byClass.set(c, [p]);
  }
  const out = new Map<string, Float64Array>();
  for (const [c, list] of byClass) {
    out.set(c, splatWeights(list, bbox, cols, rows, sigmaKm));
  }
  return out;
}

export function buildScoredField(
  points: ScoredPoint[],
  bbox: BBoxLike,
  cols: number,
  rows: number,
  sigmaKm: number,
  spec: BonusSpec,
  // 807-HOOK (#807): scored membership zones for the zones kernel (ignored by every other kind).
  zones: Zone[] = [],
): ScoredField {
  const n = cols * rows;
  const bonus = new Float64Array(n);
  // Only avoid, quiet, and variety read field.distKm; direct-only kinds
  // carry a lightweight geometry stub and skip the 2D EDT entirely.
  const needsEdt =
    spec.kind === "avoid" || spec.kind === "quiet" || spec.kind === "variety";
  const field: DistanceField = needsEdt
    ? buildDistanceField(points, bbox, cols, rows)
    : { cols, rows, bbox, distKm: EMPTY_DIST_KM };

  // 807-HOOK (#807): membership zones paint the band grid directly — inside = band score (min-wins),
  // outside = NaN (unknown, never zero); empty zones stay all-NaN so the caller clears the field.
  if (spec.kind === "zones") {
    const direct = buildZoneField(zones, bbox, cols, rows);
    return { field, bonus, sigmaKm, direct };
  }
  if (spec.kind === "area") {
    // Total nearby hectares, saturating: score = 100·S/(S+half), linear in
    // area (two 10-ha parks equal one 20-ha park) with Gaussian falloff.
    // NaN below the noise floor or where nothing lands.
    const area = splatValues(
      points,
      bbox,
      cols,
      rows,
      sigmaKm,
      (pt) => (pt as ScoredPoint).a ?? 0,
      5,
    );
    const direct = new Float64Array(n);
    const half = spec.half;
    for (let k = 0; k < n; k++) {
      const s = area[k];
      if (s > 0) {
        const raw = (100 * s) / (s + half);
        direct[k] = raw >= 3 ? (raw > 100 ? 100 : raw) : NaN;
      } else {
        direct[k] = NaN;
      }
    }
    return { field, bonus, sigmaKm, direct };
  }
  // G18B-HOOK (#173): inverse count-kernel ("sparse") — the mirror
  // image of the area branch: score = 100·half/(S+half) over the plain
  // nearby-point count (weight 1 each), green where SPARSE. First use:
  // daylight (p405 open-sky proxy — open sky, not amenity). Zero count
  // reads 100 (measured open, honestly known — buildings ARE the
  // obstruction and the inventory is near-complete). EMPTY input stays
  // all-NaN (nothing loaded is unknown — never a faked open 100).
  if (spec.kind === "sparse") {
    const direct = new Float64Array(n);
    if (points.length === 0) {
      direct.fill(NaN);
      return { field, bonus, sigmaKm, direct };
    }
    const density = splatValues(points, bbox, cols, rows, sigmaKm, () => 1, 5);
    const half = spec.half;
    const hundredHalf = 100 * half;
    for (let k = 0; k < n; k++) {
      const v = hundredHalf / (density[k] + half);
      direct[k] = v > 100 ? 100 : v;
    }
    return { field, bonus, sigmaKm, direct };
  }
  // P4-031-HOOK (#484): hard-radius witness-count bands (senscom DIY
  // air) — the map twin of _band_density/_nearby in
  // services/scoring/dims_p4_senscom.py. Each cell counts distinct
  // sensor points within radiusM (hard cutoff, equirect km at mid
  // latitude — same geometry as the "cover" branch below) and maps
  // 1 -> one, 2-3 -> twoThree, 4+ -> fourPlus. Deliberately NOT a
  // Gaussian splat: a DIY sensor 2 km away says nothing about the
  // backyard, so smoothing would fake a gradient between watched
  // balconies. Zero witnesses stays NaN (unknown, never zero — the
  // scorer reads the same gap as NULL with hinnang + EI OLE).
  if (spec.kind === "bands") {
    const direct = new Float64Array(n).fill(NaN);
    if (points.length === 0 || cols <= 0 || rows <= 0) {
      return { field, bonus, sigmaKm, direct };
    }
    const counts = new Int32Array(n);
    const spanLon = bbox.maxlon - bbox.minlon;
    const spanLat = bbox.maxlat - bbox.minlat;
    const kx = 111.32 * Math.cos((((bbox.minlat + bbox.maxlat) / 2) * Math.PI) / 180);
    const radiusKm = spec.radiusM / 1000;
    const radiusKmSq = radiusKm * radiusKm;
    const stepLon = cols > 1 ? spanLon / (cols - 1) : 0;
    const stepLat = rows > 1 ? spanLat / (rows - 1) : 0;
    const invStepLon = stepLon > 0 ? 1 / stepLon : 0;
    const invStepLat = stepLat > 0 ? 1 / stepLat : 0;
    const dxDeg = kx > 0 ? radiusKm / kx : Infinity;
    const dyDeg = radiusKm / 110.57;
    const colsM1 = cols - 1;
    const rowsM1 = rows - 1;

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!Number.isFinite(p.lon) || !Number.isFinite(p.lat)) continue;
      const ix0 =
        invStepLon > 0 ? Math.max(0, Math.floor((p.lon - dxDeg - bbox.minlon) * invStepLon) - 1) : 0;
      const ix1 =
        invStepLon > 0
          ? Math.min(colsM1, Math.ceil((p.lon + dxDeg - bbox.minlon) * invStepLon) + 1)
          : colsM1;
      if (ix0 > ix1) continue;
      const iy0 =
        invStepLat > 0 ? Math.max(0, Math.floor((p.lat - dyDeg - bbox.minlat) * invStepLat) - 1) : 0;
      const iy1 =
        invStepLat > 0
          ? Math.min(rowsM1, Math.ceil((p.lat + dyDeg - bbox.minlat) * invStepLat) + 1)
          : rowsM1;
      if (iy0 > iy1) continue;
      for (let iy = iy0; iy <= iy1; iy++) {
        const dy = (bbox.minlat + iy * stepLat - p.lat) * 110.57;
        const rem = radiusKmSq - dy * dy;
        if (rem < 0) continue;
        const rowOffset = iy * cols;
        for (let ix = ix0; ix <= ix1; ix++) {
          const dx = (bbox.minlon + ix * stepLon - p.lon) * kx;
          if (dx * dx <= rem) counts[rowOffset + ix]++;
        }
      }
    }
    const { one, twoThree, fourPlus } = spec;
    for (let k = 0; k < n; k++) {
      const cnt = counts[k];
      if (cnt > 0) {
        direct[k] = cnt <= 1 ? one : cnt <= 3 ? twoThree : fourPlus;
      }
    }
    return { field, bonus, sigmaKm, direct };
  }
  // OOKLA-HOOK (#489): nearest-tile download bands (ookla fixed /
  // mobile) — the map twin of _nearest_tile/_band_d in
  // services/scoring/dims_p4_ookla.py. Each cell joins the nearest
  // QUALIFYING tile centroid (download average present, >= minTests
  // quarterly tests) within radiusM (hard cutoff, equirect km at mid
  // latitude — same geometry as the "bands"/"cover" branches) and
  // renders its band. Deliberately NOT a Gaussian splat and NOT an
  // average: smoothing would fake a gradient between measured
  // squares. No qualifying tile stays NaN (unknown, never zero — the
  // scorer reads the same gap as NULL with hinnang + EI OLE).
  // OOKLA-HOOK (#516): the per-cell ooklaTileAt loop used to cost
  // cells x tiles (~43 s for the Tallinn view) and froze the tab — now
  // routed through the indexed ooklaDirectField (cell-identical
  // output, see its header + parity test).
  if (spec.kind === "tileband") {
    const direct = ooklaDirectField(points, bbox, cols, rows, spec.radiusM, spec.minTests);
    return { field, bonus, sigmaKm, direct };
  }
  // TERVISE-HOOK (#494): nearest-point quality bands (Terviseamet
  // bathing water) — the map twin of terviseBandAt in
  // ./layers_tervise. Each cell takes the NEAREST point's q within
  // radiusM (hard cutoff, equirect km at mid latitude — same geometry
  // as the "bands" branch above) and renders that band. Deliberately
  // NOT a Gaussian splat: a beach 2 km away says nothing about the
  // backyard, so smoothing would fake a gradient between monitored
  // shores. No point in radius, or nearest q absent, stays NaN
  // (unknown, never zero — the scorer reads the same gap as NULL).
  if (spec.kind === "qbands") {
    const direct = new Float64Array(n).fill(NaN);
    if (points.length === 0 || cols <= 0 || rows <= 0) {
      return { field, bonus, sigmaKm, direct };
    }
    const bestSq = new Float64Array(n).fill(INF);
    const spanLon = bbox.maxlon - bbox.minlon;
    const spanLat = bbox.maxlat - bbox.minlat;
    const kx = 111.32 * Math.cos((((bbox.minlat + bbox.maxlat) / 2) * Math.PI) / 180);
    const radiusKm = spec.radiusM / 1000;
    const radiusKmSq = radiusKm * radiusKm;
    const stepLon = cols > 1 ? spanLon / (cols - 1) : 0;
    const stepLat = rows > 1 ? spanLat / (rows - 1) : 0;
    const invStepLon = stepLon > 0 ? 1 / stepLon : 0;
    const invStepLat = stepLat > 0 ? 1 / stepLat : 0;
    const dxDeg = kx > 0 ? radiusKm / kx : Infinity;
    const dyDeg = radiusKm / 110.57;
    const colsM1 = cols - 1;
    const rowsM1 = rows - 1;

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!Number.isFinite(p.lon) || !Number.isFinite(p.lat)) continue;
      const ix0 =
        invStepLon > 0 ? Math.max(0, Math.floor((p.lon - dxDeg - bbox.minlon) * invStepLon) - 1) : 0;
      const ix1 =
        invStepLon > 0
          ? Math.min(colsM1, Math.ceil((p.lon + dxDeg - bbox.minlon) * invStepLon) + 1)
          : colsM1;
      if (ix0 > ix1) continue;
      const iy0 =
        invStepLat > 0 ? Math.max(0, Math.floor((p.lat - dyDeg - bbox.minlat) * invStepLat) - 1) : 0;
      const iy1 =
        invStepLat > 0
          ? Math.min(rowsM1, Math.ceil((p.lat + dyDeg - bbox.minlat) * invStepLat) + 1)
          : rowsM1;
      if (iy0 > iy1) continue;
      const q = p.q;
      const band = typeof q === "number" && Number.isFinite(q) ? q : NaN;
      for (let iy = iy0; iy <= iy1; iy++) {
        const dy = (bbox.minlat + iy * stepLat - p.lat) * 110.57;
        const dy2 = dy * dy;
        if (dy2 > radiusKmSq) continue;
        const rowOffset = iy * cols;
        for (let ix = ix0; ix <= ix1; ix++) {
          const dx = (bbox.minlon + ix * stepLon - p.lon) * kx;
          const d2 = dx * dx + dy2;
          if (d2 <= radiusKmSq) {
            const idx = rowOffset + ix;
            if (d2 < bestSq[idx]) {
              bestSq[idx] = d2;
              direct[idx] = band;
            }
          }
        }
      }
    }
    return { field, bonus, sigmaKm, direct };
  }
  // SPORT-HOOK (#607): nearest-venue distance bands (sport pool/hall/
  // field) — the map twin of sportBandAt in ./layers_p4_sport. Each
  // cell takes the NEAREST point's distance band within radiusM (hard
  // cutoff, same equirect geometry as the "qbands" branch above) via
  // the spec edges (byte parity with PROX_BANDS in
  // services/scoring/dims_p4_sportreg.py). Deliberately NOT a Gaussian
  // splat: a hall 3 km away says nothing about the backyard, so
  // smoothing would fake a gradient between venues. No point in radius
  // stays NaN (unknown, never zero — the scorer reads the same gap as
  // NULL).
  if (spec.kind === "dbands") {
    const direct = new Float64Array(n).fill(NaN);
    if (points.length === 0 || cols <= 0 || rows <= 0) {
      return { field, bonus, sigmaKm, direct };
    }
    const bestSq = new Float64Array(n).fill(INF);
    const spanLon = bbox.maxlon - bbox.minlon;
    const spanLat = bbox.maxlat - bbox.minlat;
    const kx = 111.32 * Math.cos((((bbox.minlat + bbox.maxlat) / 2) * Math.PI) / 180);
    const radiusKm = spec.radiusM / 1000;
    const radiusKmSq = radiusKm * radiusKm;
    const stepLon = cols > 1 ? spanLon / (cols - 1) : 0;
    const stepLat = rows > 1 ? spanLat / (rows - 1) : 0;
    const invStepLon = stepLon > 0 ? 1 / stepLon : 0;
    const invStepLat = stepLat > 0 ? 1 / stepLat : 0;
    const dxDeg = kx > 0 ? radiusKm / kx : Infinity;
    const dyDeg = radiusKm / 110.57;
    const colsM1 = cols - 1;
    const rowsM1 = rows - 1;

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!Number.isFinite(p.lon) || !Number.isFinite(p.lat)) continue;
      const ix0 =
        invStepLon > 0 ? Math.max(0, Math.floor((p.lon - dxDeg - bbox.minlon) * invStepLon) - 1) : 0;
      const ix1 =
        invStepLon > 0
          ? Math.min(colsM1, Math.ceil((p.lon + dxDeg - bbox.minlon) * invStepLon) + 1)
          : colsM1;
      if (ix0 > ix1) continue;
      const iy0 =
        invStepLat > 0 ? Math.max(0, Math.floor((p.lat - dyDeg - bbox.minlat) * invStepLat) - 1) : 0;
      const iy1 =
        invStepLat > 0
          ? Math.min(rowsM1, Math.ceil((p.lat + dyDeg - bbox.minlat) * invStepLat) + 1)
          : rowsM1;
      if (iy0 > iy1) continue;
      for (let iy = iy0; iy <= iy1; iy++) {
        const dy = (bbox.minlat + iy * stepLat - p.lat) * 110.57;
        const dy2 = dy * dy;
        if (dy2 > radiusKmSq) continue;
        const rowOffset = iy * cols;
        for (let ix = ix0; ix <= ix1; ix++) {
          const dx = (bbox.minlon + ix * stepLon - p.lon) * kx;
          const d2 = dx * dx + dy2;
          if (d2 <= radiusKmSq) {
            const idx = rowOffset + ix;
            if (d2 < bestSq[idx]) bestSq[idx] = d2;
          }
        }
      }
    }
    const edges = spec.edges;
    const edgeCount = edges.length;
    for (let k = 0; k < n; k++) {
      const d2 = bestSq[k];
      if (d2 === INF) continue;
      const distM = Math.sqrt(d2) * 1000;
      for (let e = 0; e < edgeCount; e++) {
        if (distM <= edges[e][0]) {
          direct[k] = edges[e][1];
          break;
        }
      }
    }
    return { field, bonus, sigmaKm, direct };
  }
  // FIXIT-HOOK (#623): report pins render markers ONLY — the field
  // stays unknown everywhere BY DECISION (pins measure reporting
  // activity, not place quality; there is no scorer table to mirror).
  // All-NaN direct paints nothing (never zero, never a faked score);
  // the markers ride selectOverlayPoints, not this grid.
  if (spec.kind === "pins") {
    const direct = new Float64Array(n).fill(NaN);
    return { field, bonus, sigmaKm, direct };
  }
  if (spec.kind === "trips") {
    // Total nearby weekday departures, saturating: score = 100·S/(S+half),
    // linear in service (two 500-trip stops equal one 1000-trip stop) with
    // Gaussian falloff. Only the multi-mode kicker lands in bonus; the
    // combined score adds it on top (capped at 100).
    const trips = splatValues(
      points,
      bbox,
      cols,
      rows,
      sigmaKm,
      (p) => (p as ScoredPoint).t ?? 0,
      5,
    );
    const classes = classSplats(points, (p) => stopMode(p.tags), bbox, cols, rows, sigmaKm);
    const classArrays = Array.from(classes.values());
    const numClasses = classArrays.length;
    const canEarnModeBonus = numClasses >= spec.minModes;
    const direct = new Float64Array(n);
    const half = spec.half;
    const minModes = spec.minModes;
    const modeBonus = spec.modeBonus;
    for (let k = 0; k < n; k++) {
      const s = trips[k];
      if (s > 0) {
        const raw = (100 * s) / (s + half);
        direct[k] = raw >= 3 ? (raw > 100 ? 100 : raw) : NaN;
      } else {
        direct[k] = NaN;
      }
      if (canEarnModeBonus) {
        let modes = 0;
        for (let c = 0; c < numClasses; c++) {
          if (classArrays[c][k] > PRESENT) modes++;
        }
        bonus[k] = modes >= minModes ? modeBonus : 0;
      }
    }
    return { field, bonus, sigmaKm, direct };
  }
  // B6-HOOK (#133) + G07-HOOK (#140) + G03-HOOK (#151): quiet layers
  // bake nearest-source calmness/cleanliness/drainage directly
  // 100·d/(d+halfM) — 0 on the source, 50 at halfM. The shared
  // proximityValue decay would render them inverted (green ON the
  // airfield), and without this branch quiet layers would fall into
  // the variety path below and crash on spec.key. No bonus splat.
  // droneviab degrades to its clearance leg here (batch4 rideshare
  // precedent: the raster carries the full two-signal field, the
  // fallback the honest subset). +Inf stays NaN (unknown, never faked).
  // G11D-HOOK (#135): nearest-source calmness for inverted badness
  // layers (trailprivacy): 0 on the source, 50 at halfM; featureless
  // input stays unknown (NaN), never a faked calm 100.
  // G06B-HOOK (#139): inverse ("avoid") proximity — currently only the
  // G06B woodfire layer (p356). Score = 100·(1−2^(−d/half)) from the
  // nearest-feature distance field: 0 on top of a feature, 50 at half
  // km, →100 far away. Mirrors goodnessAt's avoid branch and the
  // walk-raster stamp, so the Euclidean fallback agrees with the raster
  // about direction (near wood = low fire-safety score). NaN past the
  // field (unreachable stays unknown, never faked safe).
  if (spec.kind === "avoid") {
    const direct = new Float64Array(n);
    const distKm = field.distKm;
    const negLn2OverHalf = -Math.LN2 / spec.half;
    for (let k = 0; k < n; k++) {
      const d = distKm[k];
      if (!Number.isFinite(d)) {
        direct[k] = NaN;
        continue;
      }
      const raw = 100 * (1 - Math.exp(d * negLn2OverHalf));
      direct[k] = raw > 100 ? 100 : raw < 0 ? 0 : raw;
    }
    return { field, bonus, sigmaKm, direct };
  }
  // B6-HOOK (#133) + G07-HOOK (#140): quiet layers bake nearest-source
  // calmness/cleanliness directly 100·d/(d+halfM) — 0 on the source,
  // 50 at halfM. The shared proximityValue decay would render them
  // inverted (green ON the airfield), and without this branch quiet
  // layers would fall into the variety path below and crash on
  // spec.key. No bonus splat. droneviab degrades to its clearance leg
  // here (batch4 rideshare precedent: the raster carries the full
  // two-signal field, the fallback the honest subset). +Inf stays NaN
  // (unknown, never faked).
  if (spec.kind === "quiet") {
    const direct = new Float64Array(n);
    const distKm = field.distKm;
    const halfKm = spec.halfM / 1000;
    for (let k = 0; k < n; k++) {
      const d = distKm[k];
      if (d === INF) {
        direct[k] = NaN;
      } else {
        const v = (100 * d) / (d + halfKm);
        direct[k] = v > 100 ? 100 : v;
      }
    }
    return { field, bonus, sigmaKm, direct };
  }
  // B10C-HOOK (#230): measured-coverage discs (mobile fallback when the
  // raster is missing). Each point carries its MEASURED footprint radius
  // in tags.ulatus_m — the centroid is a measurement site, never a
  // tower. Cell score = strongest covering disc 100·(1-d/r),
  // max-merged; outside every disc stays NaN (unknown, never zero).
  // Points without a range carry no usable measurement and are skipped.
  if (spec.kind === "cover") {
    const direct = new Float64Array(n).fill(NaN);
    if (points.length === 0 || cols <= 0 || rows <= 0) {
      return { field, bonus, sigmaKm, direct };
    }
    // Same geometry as buildDistanceField: fencepost nodes, equirect
    // projection at mid latitude (not haversine — consistent in-module).
    const spanLon = bbox.maxlon - bbox.minlon;
    const spanLat = bbox.maxlat - bbox.minlat;
    const kx = 111.32 * Math.cos((((bbox.minlat + bbox.maxlat) / 2) * Math.PI) / 180);
    const stepLon = cols > 1 ? spanLon / (cols - 1) : 0;
    const stepLat = rows > 1 ? spanLat / (rows - 1) : 0;
    const invStepLon = stepLon > 0 ? 1 / stepLon : 0;
    const invStepLat = stepLat > 0 ? 1 / stepLat : 0;
    const colsM1 = cols - 1;
    const rowsM1 = rows - 1;

    for (let i = 0; i < points.length; i++) {
      const p = points[i];
      if (!Number.isFinite(p.lon) || !Number.isFinite(p.lat)) continue;
      const rM = Number(p.tags?.ulatus_m);
      if (!Number.isFinite(rM) || rM <= 0) continue;
      const rKm = rM / 1000;
      const rKmSq = rKm * rKm;
      const invRKm = 1 / rKm;
      const dxDeg = kx > 0 ? rKm / kx : Infinity;
      const dyDeg = rKm / 110.57;
      const ix0 =
        invStepLon > 0 ? Math.max(0, Math.floor((p.lon - dxDeg - bbox.minlon) * invStepLon) - 1) : 0;
      const ix1 =
        invStepLon > 0
          ? Math.min(colsM1, Math.ceil((p.lon + dxDeg - bbox.minlon) * invStepLon) + 1)
          : colsM1;
      if (ix0 > ix1) continue;
      const iy0 =
        invStepLat > 0 ? Math.max(0, Math.floor((p.lat - dyDeg - bbox.minlat) * invStepLat) - 1) : 0;
      const iy1 =
        invStepLat > 0
          ? Math.min(rowsM1, Math.ceil((p.lat + dyDeg - bbox.minlat) * invStepLat) + 1)
          : rowsM1;
      if (iy0 > iy1) continue;
      for (let iy = iy0; iy <= iy1; iy++) {
        const dy = (bbox.minlat + iy * stepLat - p.lat) * 110.57;
        const dy2 = dy * dy;
        if (dy2 > rKmSq) continue;
        const rowOffset = iy * cols;
        for (let ix = ix0; ix <= ix1; ix++) {
          const dx = (bbox.minlon + ix * stepLon - p.lon) * kx;
          const d2 = dx * dx + dy2;
          if (d2 > rKmSq) continue;
          const v = Math.min(100, 100 * (1 - Math.sqrt(d2) * invRKm));
          const idx = rowOffset + ix;
          const cur = direct[idx];
          if (Number.isNaN(cur) || v > cur) direct[idx] = v;
        }
      }
    }
    return { field, bonus, sigmaKm, direct };
  }
  {
    const classes = classSplats(
      points,
      (p) => {
        const v = p.tags?.[spec.key];
        return v !== undefined && spec.values.includes(v) ? v : null;
      },
      bbox,
      cols,
      rows,
      sigmaKm,
    );
    const classArrays = Array.from(classes.values());
    const numClasses = classArrays.length;
    if (numClasses > 1) {
      const capCount = Math.floor(spec.cap / spec.per);
      const per = spec.per;
      for (let k = 0; k < n; k++) {
        let distinct = 0;
        for (let c = 0; c < numClasses; c++) {
          if (classArrays[c][k] > PRESENT) distinct++;
        }
        if (distinct > 1) {
          const extras = distinct - 1;
          bonus[k] = per * (extras < capCount ? extras : capCount);
        }
      }
    }
  }
  return { field, bonus, sigmaKm, direct: null };
}

/** Combined node score, capped at 100; null where nothing is known. */
export function scoredAt(s: ScoredField, ix: number, iy: number): number | null {
  if (s.direct) {
    const v = s.direct[iy * s.field.cols + ix];
    // Parks carry a zero bonus (no-op); transit adds the mode kicker here.
    return Number.isNaN(v) ? null : Math.min(100, v + s.bonus[iy * s.field.cols + ix]);
  }
  const base = proximityAt(s.field, ix, iy, s.sigmaKm);
  if (base === null) return null;
  return Math.min(100, base + s.bonus[iy * s.field.cols + ix]);
}

/** Bonus lookup (0 outside). Exported for tests. */
export function bonusAt(s: ScoredField, ix: number, iy: number): number {
  if (ix < 0 || iy < 0 || ix >= s.field.cols || iy >= s.field.rows) return 0;
  return s.bonus[iy * s.field.cols + ix];
}

/** Byte RGBA upload of the combined score. */
export function scoredToRgba(s: ScoredField): Uint8ClampedArray {
  const { cols, rows, distKm } = s.field;
  const n = cols * rows;
  const out = new Uint8ClampedArray(n * 4);
  const bonus = s.bonus;
  const direct = s.direct;
  if (direct) {
    for (let k = 0; k < n; k++) {
      const v = direct[k];
      const combined = Number.isNaN(v) ? 0 : Math.min(100, v + bonus[k]);
      const o = k * 4;
      // Unknown renders as score-0 red (user-asked); hover still reports
      // no-data, so the distinction survives in the readout.
      const [r, g, b] = colorForValue(combined);
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = 255;
    }
  } else {
    const invSigma = -1 / s.sigmaKm;
    for (let k = 0; k < n; k++) {
      const d = distKm[k];
      const combined = Number.isFinite(d)
        ? Math.min(100, 100 * Math.exp(d * invSigma) + bonus[k])
        : 0;
      const o = k * 4;
      const [r, g, b] = colorForValue(combined);
      out[o] = r;
      out[o + 1] = g;
      out[o + 2] = b;
      out[o + 3] = 255;
    }
  }
  return out;
}

/** Hover readback of the combined score. */
export function sampleScored(
  s: ScoredField,
  lon: number,
  lat: number,
): { value: number; coverage: number } | null {
  const { cols, rows, bbox } = s.field;
  const gx = ((lon - bbox.minlon) / (bbox.maxlon - bbox.minlon)) * (cols - 1);
  const gy = ((lat - bbox.minlat) / (bbox.maxlat - bbox.minlat)) * (rows - 1);
  if (gx < 0 || gy < 0 || gx > cols - 1 || gy > rows - 1) return null;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = x0 + 1 < cols ? x0 + 1 : cols - 1;
  const y1 = y0 + 1 < rows ? y0 + 1 : rows - 1;
  const fx = gx - x0;
  const fy = gy - y0;
  const fx0 = 1 - fx;
  const fy0 = 1 - fy;
  let sv = 0;
  let sw = 0;

  let vv = scoredAt(s, x0, y0);
  if (vv !== null) {
    const fw = fx0 * fy0;
    sv += fw * vv;
    sw += fw;
  }
  vv = scoredAt(s, x1, y0);
  if (vv !== null) {
    const fw = fx * fy0;
    sv += fw * vv;
    sw += fw;
  }
  vv = scoredAt(s, x0, y1);
  if (vv !== null) {
    const fw = fx0 * fy;
    sv += fw * vv;
    sw += fw;
  }
  vv = scoredAt(s, x1, y1);
  if (vv !== null) {
    const fw = fx * fy;
    sv += fw * vv;
    sw += fw;
  }

  if (sw <= 0) return null;
  return { value: sv / sw, coverage: 1 };
}

/**
 * Grid resolution for a view: cells ~σ/6 km (block-level at city zoom),
 * clamped so country views stay tractable. Cells are square-in-km.
 */
export function fieldResolution(
  bbox: BBoxLike,
  sigmaKm: number,
  maxCols = 2048,
): { cols: number; rows: number } {
  const midLat = ((bbox.minlat + bbox.maxlat) / 2) * (Math.PI / 180);
  const spanKmX = (bbox.maxlon - bbox.minlon) * 111.32 * Math.cos(midLat);
  const spanKmY = (bbox.maxlat - bbox.minlat) * 110.57;
  let cellKm = Math.max(spanKmX, spanKmY) / 1200;
  cellKm = Math.min(5, Math.max(0.05, cellKm));
  let cols = Math.round(spanKmX / cellKm);
  let rows = Math.round(spanKmY / cellKm);
  if (cols > maxCols) {
    // Shrink the cell to fit: squareness preserved, detail reduced evenly.
    const s = spanKmX / maxCols;
    cols = maxCols;
    rows = Math.round(spanKmY / s);
  }
  rows = Math.min(2048, Math.max(1, rows));
  cols = Math.min(maxCols, Math.max(1, cols));
  void sigmaKm;
  return { cols, rows };
}

/** Scoring-mirroring value: 100 at the feature, exponential falloff. */
export function proximityValue(distKm: number, sigmaKm: number): number | null {
  if (!Number.isFinite(distKm)) return null;
  return 100 * Math.exp(-distKm / sigmaKm);
}

export function proximityAt(
  f: DistanceField,
  ix: number,
  iy: number,
  sigmaKm: number,
): number | null {
  if (ix < 0 || iy < 0 || ix >= f.cols || iy >= f.rows) return null;
  return proximityValue(f.distKm[iy * f.cols + ix], sigmaKm);
}

/** Byte RGBA upload: LUT color; opaque everywhere known, clear where not. */
export function fieldToRgba(f: DistanceField, sigmaKm: number): Uint8ClampedArray {
  const out = new Uint8ClampedArray(f.cols * f.rows * 4);
  for (let k = 0; k < f.cols * f.rows; k++) {
    const v = proximityValue(f.distKm[k], sigmaKm);
    const o = k * 4;
    if (v === null) {
      out[o + 3] = 0;
      continue;
    }
    const [r, g, b] = colorForValue(v);
    out[o] = r;
    out[o + 1] = g;
    out[o + 2] = b;
    out[o + 3] = 255;
  }
  return out;
}

/** Hover readback: bilinear on distance, then mapped — mirrors the GPU. */
export function sampleField(
  f: DistanceField,
  lon: number,
  lat: number,
  sigmaKm: number,
): { value: number; coverage: number } | null {
  const { cols, rows, bbox, distKm } = f;
  const gx = ((lon - bbox.minlon) / (bbox.maxlon - bbox.minlon)) * (cols - 1);
  const gy = ((lat - bbox.minlat) / (bbox.maxlat - bbox.minlat)) * (rows - 1);
  if (gx < 0 || gy < 0 || gx > cols - 1 || gy > rows - 1) return null;
  const x0 = Math.floor(gx);
  const y0 = Math.floor(gy);
  const x1 = x0 + 1 < cols ? x0 + 1 : cols - 1;
  const y1 = y0 + 1 < rows ? y0 + 1 : rows - 1;
  const fx = gx - x0;
  const fy = gy - y0;
  const fx0 = 1 - fx;
  const fy0 = 1 - fy;
  const row0 = y0 * cols;
  const row1 = y1 * cols;
  let d = 0;
  let wsum = 0;

  let dd = distKm[row0 + x0];
  if (Number.isFinite(dd)) {
    const fw = fx0 * fy0;
    d += fw * dd;
    wsum += fw;
  }
  dd = distKm[row0 + x1];
  if (Number.isFinite(dd)) {
    const fw = fx * fy0;
    d += fw * dd;
    wsum += fw;
  }
  dd = distKm[row1 + x0];
  if (Number.isFinite(dd)) {
    const fw = fx0 * fy;
    d += fw * dd;
    wsum += fw;
  }
  dd = distKm[row1 + x1];
  if (Number.isFinite(dd)) {
    const fw = fx * fy;
    d += fw * dd;
    wsum += fw;
  }

  if (wsum <= 0) return null;
  const v = proximityValue(d / wsum, sigmaKm);
  return v === null ? null : { value: v, coverage: 1 };
}
