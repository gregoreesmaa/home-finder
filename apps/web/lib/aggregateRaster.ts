// Combined aggregate agreement view (#810).
//
// Every goodness layer already speaks one language: the standard byte
// raster from #809 (0..100 goodness, white = best, 255 = unknown, never
// blended). This module combines those rasters cell-by-cell into one
// agreement field and paints it green/red/orange:
//
// - green where most layers agree the place is good,
// - red where most agree it is bad,
// - orange-ish where it is ~50/50 (middling mean OR layers disagree).
//
// NODATA HONESTY: only layers with data (byte != 255) at a cell count
// toward that cell. A cell no layer covers stays unknown and renders
// transparent — never mid-orange. A layer with weight 0 is excluded
// everywhere, same as absent.

import type { BBoxLike } from "./layers";
import {
  STANDARD_UNKNOWN,
  conformsToGrid,
  type StandardRaster,
} from "./standardRaster";
import { WATER_BLUE } from "./waterMask";

/** Combining modes, switchable live on the aggregate route. */
export type CombineMode = "average" | "multiply" | "overlay";
export const COMBINE_MODES: CombineMode[] = ["average", "multiply", "overlay"];

/** Human one-liners for the mode switch (Estonian, like the /layers UI). */
export const COMBINE_MODE_LABEL: Record<CombineMode, string> = {
  average: "Keskmine — kihtide kaalutud keskmine",
  multiply: "Korrutav — üks halb kiht tõmbab alla (range AND)",
  overlay: "Ülekate — iga kiht võimendab/vähendab jooksvalt",
};

/**
 * Weighted disagreement (std) at which a cell would read fully
 * contested (pure orange) regardless of its mean. Below it the base
 * ramp shows through. Judgment call: 25 goodness points is roughly
 * the gap between "hea" and "keskmine" on one layer.
 *
 * NOTE: the pull toward orange never actually reaches 1 — see
 * CONTEST_MAX_PULL. Real-data calibration (#823, Tallinn 2026-09,
 * 115 feeds: spread min 18.9 / p50 29.2, i.e. every land cell pulled
 * >= 0.75) showed an uncapped pull flattens dense viewports to 100%
 * orange and buries the #819 recalibrated ramp entirely.
 */
export const CONTEST_SPREAD = 35;

/**
 * Cap on the contested-spread pull toward orange (#823): even a
 * maximally disagreed cell keeps most of its ramp color, so the upper
 * quartile still reads clearly green and the lower quartile clearly
 * red while contested areas keep a subtle amber tint.
 */
export const CONTEST_MAX_PULL = 0.28;

/** Ramp stops: unanimous bad -> red-orange -> contested -> lime -> unanimous good. */
export const AGREE_RED: readonly [number, number, number] = [220, 38, 38];
const AGREE_RED_ORANGE: readonly [number, number, number] = [236, 98, 25];
export const AGREE_ORANGE: readonly [number, number, number] = [245, 158, 11];
const AGREE_LIME: readonly [number, number, number] = [84, 184, 62];
export const AGREE_GREEN: readonly [number, number, number] = [22, 163, 74];

/** Opaque where known (like scoredToRgba); unknown stays transparent. */
export const AGREE_ALPHA = 255;

export interface AggregateInput {
  raster: StandardRaster;
  /** Relative weight; <= 0 excludes the layer everywhere. */
  weight: number;
}

export interface AggregateField {
  cols: number;
  rows: number;
  bbox: BBoxLike;
  /** Combined 0..100 score; NaN where no layer has data. */
  mean: Float64Array;
  /** Weighted std of the known raw values; NaN where nothing known. */
  spread: Float64Array;
  /** How many layers had data at the cell (weight > 0 and byte known). */
  known: Uint16Array;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerp3(
  a: readonly [number, number, number],
  b: readonly [number, number, number],
  t: number,
): [number, number, number] {
  return [lerp(a[0], b[0], t), lerp(a[1], b[1], t), lerp(a[2], b[2], t)];
}

/** Photoshop overlay on 0..1: boosts highs, crushes lows, 0.5 neutral. */
function overlayBlend(base: number, coat: number): number {
  return base < 0.5
    ? 2 * base * coat
    : 1 - 2 * (1 - base) * (1 - coat);
}

/**
 * Combine standard rasters on one shared grid. Layers whose grid does
 * not conform (or whose weight is <= 0 / non-finite) are skipped, never
 * resampled silently — the aggregate route builds every layer on the
 * same grid, so a skip always means a caller bug, not a data gap.
 */
export function combineStandardRasters(
  layers: AggregateInput[],
  grid: { cols: number; rows: number; bbox: BBoxLike },
  mode: CombineMode,
): AggregateField {
  const { cols, rows, bbox } = grid;
  const n = cols * rows;
  const mean = new Float64Array(n).fill(NaN);
  const spread = new Float64Array(n).fill(NaN);
  const known = new Uint16Array(n);
  const active = layers.filter(
    (l) => Number.isFinite(l.weight) && l.weight > 0 && conformsToGrid(l.raster, grid),
  );
  const m = active.length;
  if (m === 0) {
    return { cols, rows, bbox: { ...bbox }, mean, spread, known };
  }
  const byteArrays: Uint8Array[] = new Array(m);
  const weights = new Float64Array(m);
  for (let i = 0; i < m; i++) {
    byteArrays[i] = active[i].raster.bytes;
    weights[i] = active[i].weight;
  }
  for (let k = 0; k < n; k++) {
    let wSum = 0;
    let acc = 0;
    let c = 0;
    // Raw weighted mean of the known values: the disagreement
    // baseline, identical for every mode (a mode must never fake
    // consensus or dissent — spread measures the layers, not the
    // blend math).
    let rawSum = 0;
    if (mode === "multiply") {
      // Weighted geometric mean (AND-like): every known layer must
      // rate the cell well for the cell to read well. A known 0 from
      // any layer zeroes the cell — strict by decision, documented in
      // the mode label ("range AND").
      let logSum = 0;
      let zeroed = false;
      for (let i = 0; i < m; i++) {
        const b = byteArrays[i][k];
        if (b === STANDARD_UNKNOWN) continue;
        const w = weights[i];
        rawSum += w * b;
        wSum += w;
        c++;
        if (b <= 0) {
          zeroed = true;
          continue;
        }
        logSum += w * Math.log(b / 100);
      }
      if (wSum > 0) acc = zeroed ? 0 : 100 * Math.exp(logSum / wSum);
    } else if (mode === "overlay") {
      // Sequential overlay coats over neutral 50: each known layer
      // pulls the running value toward overlay(acc, v) with strength
      // = its share of the cell's known weight (unknown layers never
      // dilute the coats). Order is input (registry) order; weights
      // act as coat opacity, so weight edits re-render. From neutral
      // 50 a lone full-strength coat reproduces its layer exactly
      // (overlay(0.5, x) = x), so single coverage never shifts color.
      let cellW = 0;
      for (let i = 0; i < m; i++) {
        const b = byteArrays[i][k];
        if (b === STANDARD_UNKNOWN) continue;
        const w = weights[i];
        cellW += w;
        rawSum += w * b;
        c++;
      }
      if (cellW > 0) {
        acc = 50;
        for (let i = 0; i < m; i++) {
          const b = byteArrays[i][k];
          if (b === STANDARD_UNKNOWN) continue;
          const alpha = weights[i] / cellW;
          acc = lerp(acc, 100 * overlayBlend(acc / 100, b / 100), alpha);
        }
        wSum = cellW;
      }
    } else {
      for (let i = 0; i < m; i++) {
        const b = byteArrays[i][k];
        if (b === STANDARD_UNKNOWN) continue;
        const w = weights[i];
        acc += w * b;
        wSum += w;
        c++;
      }
      if (wSum > 0) acc /= wSum;
    }
    if (wSum === 0) continue; // no layer knows this cell: stays NaN
    mean[k] = acc;
    // known counts layers, not weight: "12 kihti" on hover.
    known[k] = c;
    const rawMean = mode === "average" ? acc : rawSum / wSum;
    // Weighted disagreement around the raw mean over the same known
    // set, whatever the mode.
    let vSum = 0;
    for (let i = 0; i < m; i++) {
      const b = byteArrays[i][k];
      if (b === STANDARD_UNKNOWN) continue;
      const d = b - rawMean;
      vSum += weights[i] * d * d;
    }
    spread[k] = Math.sqrt(vSum / wSum);
  }
  return { cols, rows, bbox: { ...bbox }, mean, spread, known };
}

/**
 * Viewport recalibration scale (#819): min/max of the combined means
 * over the visible field. Green = best visible cell, red = worst
 * visible cell, so zoomed-in views with little absolute variation
 * still read. Recomputed from the field whenever the view settles
 * (the aggregate route rebuilds the field per debounced view).
 */
export interface ViewportScale {
  min: number;
  max: number;
  spreadLow?: number;
  spreadHigh?: number;
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return NaN;
  if (sorted.length === 1) return sorted[0];
  const idx = p * (sorted.length - 1);
  const lo = Math.floor(idx);
  const hi = Math.ceil(idx);
  if (lo === hi) return sorted[lo];
  return sorted[lo] + (sorted[hi] - sorted[lo]) * (idx - lo);
}

/**
 * Robust viewport scale over the finite combined means; null when no
 * cell is known. For fields with >= 20 finite non-water cells, uses
 * p5/p95 (falling back to raw min/max if p95 - p5 <= 1e-6) so single-
 * cell outliers cannot crush the residential bulk into a narrow band.
 * When `spread` is present on >= 20 cells, also records p10/p90 as
 * `spreadLow`/`spreadHigh` for relative disagreement tinting.
 * Nodata cells (NaN / known 0) and open-water cells (#821) are
 * excluded.
 */
export function viewportScaleFor(
  field: Pick<AggregateField, "mean"> & Partial<Pick<AggregateField, "spread">>,
  water?: Uint8Array | null,
): ViewportScale | null {
  const means: number[] = [];
  const spreads: number[] = [];
  const hasSpread = field.spread !== undefined;
  for (let k = 0; k < field.mean.length; k++) {
    if (water && water[k] === 1) continue;
    const m = field.mean[k];
    if (!Number.isFinite(m)) continue;
    means.push(m);
    if (hasSpread) {
      const s = field.spread![k];
      if (Number.isFinite(s)) spreads.push(s);
    }
  }
  if (means.length === 0) return null;
  means.sort((a, b) => a - b);
  const rawMin = means[0];
  const rawMax = means[means.length - 1];
  if (means.length < 20) {
    return { min: rawMin, max: rawMax };
  }
  const p5 = percentile(means, 0.05);
  const p95 = percentile(means, 0.95);
  const min = p95 - p5 > 1e-6 ? p5 : rawMin;
  const max = p95 - p5 > 1e-6 ? p95 : rawMax;
  if (spreads.length >= 20) {
    spreads.sort((a, b) => a - b);
    return {
      min,
      max,
      spreadLow: percentile(spreads, 0.1),
      spreadHigh: percentile(spreads, 0.9),
    };
  }
  return { min, max };
}

/**
 * Map a raw combined mean onto the 0..100 ramp under a viewport
 * scale. Output is clamped to [0, 100] so p5/p95 tails map cleanly
 * to 0 and 100. A degenerate (uniform) viewport keeps the absolute
 * value so a uniformly good view does not flip to mid-orange.
 */
export function recalibratedMean(
  meanValue: number,
  scale: ViewportScale | null | undefined,
): number {
  if (!scale) return Math.min(100, Math.max(0, meanValue));
  const span = scale.max - scale.min;
  if (!(span > 1e-9)) return Math.min(100, Math.max(0, meanValue));
  return Math.min(100, Math.max(0, ((meanValue - scale.min) / span) * 100));
}

/**
 * Agreement color for one cell: crisp 5-stop red->red-orange->orange->
 * lime->green ramp by mean, then subtly pulled toward orange by
 * disagreement (capped at CONTEST_MAX_PULL).
 *
 * When a viewport scale provides `spreadLow`/`spreadHigh`, the pull
 * tracks relative disagreement within the viewport so uniformly high-
 * spread cities still show clear green/red structure while relatively
 * more contested pockets get a subtle amber tint.
 */
export function agreementColorFor(
  meanValue: number,
  spreadValue: number,
  scale?: ViewportScale | null,
): [number, number, number] {
  const v = recalibratedMean(meanValue, scale);
  let base: [number, number, number];
  if (v <= 25) {
    base = lerp3(AGREE_RED, AGREE_RED_ORANGE, v / 25);
  } else if (v <= 50) {
    base = lerp3(AGREE_RED_ORANGE, AGREE_ORANGE, (v - 25) / 25);
  } else if (v <= 75) {
    base = lerp3(AGREE_ORANGE, AGREE_LIME, (v - 50) / 25);
  } else {
    base = lerp3(AGREE_LIME, AGREE_GREEN, (v - 75) / 25);
  }
  let t: number;
  if (
    scale?.spreadLow !== undefined &&
    scale?.spreadHigh !== undefined &&
    scale.spreadHigh - scale.spreadLow > 1e-6
  ) {
    const rel = (spreadValue - scale.spreadLow) / (scale.spreadHigh - scale.spreadLow);
    t = Math.min(CONTEST_MAX_PULL, Math.max(0, rel * CONTEST_MAX_PULL));
  } else {
    t = Math.min(CONTEST_MAX_PULL, Math.max(0, spreadValue / CONTEST_SPREAD));
  }
  return lerp3(base, AGREE_ORANGE, t);
}

/**
 * Paint the agreement field; unknown cells stay transparent (alpha 0).
 *
 * Pass a viewport scale (viewportScaleFor of this field) for the
 * recalibrated gradient (#819). Omitting it paints absolute colors.
 * Open-water cells (#821, optional mask) paint fixed WATER_BLUE —
 * never the goodness ramp — so sea/lakes cannot be mistaken for
 * scored land.
 */
export function aggregateToRgba(
  f: AggregateField,
  scale?: ViewportScale | null,
  water?: Uint8Array | null,
): Uint8ClampedArray {
  const total = f.cols * f.rows;
  const out = new Uint8ClampedArray(total * 4);
  const meanArr = f.mean;
  const spreadArr = f.spread;
  const knownArr = f.known;
  const scaleMin = scale ? scale.min : 0;
  const scaleSpan = scale ? scale.max - scale.min : 0;
  const hasScaleSpan = Boolean(scale && scaleSpan > 1e-9);
  const hasRelSpread =
    scale?.spreadLow !== undefined &&
    scale?.spreadHigh !== undefined &&
    scale.spreadHigh - scale.spreadLow > 1e-6;
  const spreadLow = hasRelSpread ? scale!.spreadLow! : 0;
  const spreadSpan = hasRelSpread ? scale!.spreadHigh! - scale!.spreadLow! : 0;
  const wR = WATER_BLUE[0];
  const wG = WATER_BLUE[1];
  const wB = WATER_BLUE[2];
  const oR = AGREE_ORANGE[0];
  const oG = AGREE_ORANGE[1];
  const oB = AGREE_ORANGE[2];

  for (let k = 0; k < total; k++) {
    const o = k * 4;
    const m = meanArr[k];
    if (!Number.isFinite(m) || knownArr[k] === 0) {
      out[o + 3] = 0;
      continue;
    }
    if (water && water[k] === 1) {
      out[o] = wR;
      out[o + 1] = wG;
      out[o + 2] = wB;
      out[o + 3] = AGREE_ALPHA;
      continue;
    }
    const v = hasScaleSpan
      ? Math.min(100, Math.max(0, ((m - scaleMin) / scaleSpan) * 100))
      : Math.min(100, Math.max(0, m));
    let r: number;
    let g: number;
    let b: number;
    if (v <= 25) {
      const s = v / 25;
      r = AGREE_RED[0] + (AGREE_RED_ORANGE[0] - AGREE_RED[0]) * s;
      g = AGREE_RED[1] + (AGREE_RED_ORANGE[1] - AGREE_RED[1]) * s;
      b = AGREE_RED[2] + (AGREE_RED_ORANGE[2] - AGREE_RED[2]) * s;
    } else if (v <= 50) {
      const s = (v - 25) / 25;
      r = AGREE_RED_ORANGE[0] + (oR - AGREE_RED_ORANGE[0]) * s;
      g = AGREE_RED_ORANGE[1] + (oG - AGREE_RED_ORANGE[1]) * s;
      b = AGREE_RED_ORANGE[2] + (oB - AGREE_RED_ORANGE[2]) * s;
    } else if (v <= 75) {
      const s = (v - 50) / 25;
      r = oR + (AGREE_LIME[0] - oR) * s;
      g = oG + (AGREE_LIME[1] - oG) * s;
      b = oB + (AGREE_LIME[2] - oB) * s;
    } else {
      const s = (v - 75) / 25;
      r = AGREE_LIME[0] + (AGREE_GREEN[0] - AGREE_LIME[0]) * s;
      g = AGREE_LIME[1] + (AGREE_GREEN[1] - AGREE_LIME[1]) * s;
      b = AGREE_LIME[2] + (AGREE_GREEN[2] - AGREE_LIME[2]) * s;
    }
    const sp = spreadArr[k];
    const t = hasRelSpread
      ? Math.min(CONTEST_MAX_PULL, Math.max(0, ((sp - spreadLow) / spreadSpan) * CONTEST_MAX_PULL))
      : Math.min(CONTEST_MAX_PULL, Math.max(0, sp / CONTEST_SPREAD));
    out[o] = Math.round(r + (oR - r) * t);
    out[o + 1] = Math.round(g + (oG - g) * t);
    out[o + 2] = Math.round(b + (oB - b) * t);
    out[o + 3] = AGREE_ALPHA;
  }
  return out;
}

/**
 * Nearest-node readback for hover: null outside the grid or on
 * nodata. Open-water cells (#821, optional mask) report water: true
 * with NaN score so the UI never shows a land score for water.
 */
export function sampleAggregate(
  f: AggregateField,
  lon: number,
  lat: number,
  water?: Uint8Array | null,
): { score: number; spread: number; known: number; water: boolean } | null {
  const gx =
    ((lon - f.bbox.minlon) / (f.bbox.maxlon - f.bbox.minlon)) * (f.cols - 1);
  const gy =
    ((lat - f.bbox.minlat) / (f.bbox.maxlat - f.bbox.minlat)) * (f.rows - 1);
  if (!Number.isFinite(gx) || !Number.isFinite(gy)) return null;
  const ix = Math.round(gx);
  const iy = Math.round(gy);
  if (ix < 0 || iy < 0 || ix >= f.cols || iy >= f.rows) return null;
  const k = iy * f.cols + ix;
  if (f.known[k] === 0 || !Number.isFinite(f.mean[k])) return null;
  if (water && water[k] === 1) {
    return { score: NaN, spread: NaN, known: f.known[k], water: true };
  }
  return { score: f.mean[k], spread: f.spread[k], known: f.known[k], water: false };
}

/**
 * Shared aggregate grid for a view bbox: aspect-preserved, capped at
 * maxCols so ~90 per-layer EDT builds stay interactive (country view
 * lands near 200x115 ≈ 23k nodes).
 */
export function aggregateGridFor(
  bbox: BBoxLike,
  maxCols = 200,
): { cols: number; rows: number; bbox: BBoxLike } {
  const spanLon = Math.max(1e-9, bbox.maxlon - bbox.minlon);
  const spanLat = Math.max(1e-9, bbox.maxlat - bbox.minlat);
  const midLat = ((bbox.minlat + bbox.maxlat) / 2) * (Math.PI / 180);
  const kmX = spanLon * 111.32 * Math.cos(midLat);
  const kmY = spanLat * 110.57;
  const cols = Math.max(8, Math.min(maxCols, Math.round(maxCols)));
  const rows = Math.max(8, Math.min(512, Math.round((cols * kmY) / Math.max(kmX, 1e-9))));
  return { cols, rows, bbox: { ...bbox } };
}
