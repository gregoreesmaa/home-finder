// Regression tests for the aggregate agreement view (#810): combine
// modes on synthetic standard rasters, weight sensitivity, and nodata
// honesty (unknown never averaged in, never rendered mid-orange).

import { describe, expect, it } from "vitest";
import type { BBoxLike } from "./layers";
import {
  AGREE_ALPHA,
  AGREE_ORANGE,
  CONTEST_MAX_PULL,
  CONTEST_SPREAD,
  agreementColorFor,
  aggregateGridFor,
  aggregateToRgba,
  combineStandardRasters,
  recalibratedMean,
  sampleAggregate,
  viewportScaleFor,
  type AggregateField,
  type AggregateInput,
  type CombineMode,
  type ViewportScale,
} from "./aggregateRaster";
import { STANDARD_UNKNOWN, type StandardRaster } from "./standardRaster";

const UNIT: BBoxLike = { minlon: 0, minlat: 0, maxlon: 1, maxlat: 1 };
const COLS = 8;
const ROWS = 6;

function mkRaster(fill: (ix: number, iy: number) => number): StandardRaster {
  const bytes = new Uint8Array(COLS * ROWS);
  for (let iy = 0; iy < ROWS; iy++) {
    for (let ix = 0; ix < COLS; ix++) {
      bytes[iy * COLS + ix] = fill(ix, iy);
    }
  }
  return { cols: COLS, rows: ROWS, bbox: { ...UNIT }, step_m: null, bytes };
}

const GRID = { cols: COLS, rows: ROWS, bbox: UNIT };
const good = (w = 1): AggregateInput => ({ raster: mkRaster(() => 90), weight: w });
const bad = (w = 1): AggregateInput => ({ raster: mkRaster(() => 10), weight: w });
const mid = (w = 1): AggregateInput => ({ raster: mkRaster(() => 50), weight: w });

const MODES: CombineMode[] = ["average", "multiply", "overlay"];

describe("combine: agreement on synthetic rasters", () => {
  it("unanimous good reads high, unanimous bad reads low (every mode)", () => {
    for (const mode of MODES) {
      const g = combineStandardRasters([good(), good()], GRID, mode);
      const b = combineStandardRasters([bad(), bad()], GRID, mode);
      for (let k = 0; k < COLS * ROWS; k++) {
        expect(g.mean[k]).toBeGreaterThan(75);
        expect(b.mean[k]).toBeLessThan(25);
        expect(g.known[k]).toBe(2);
        expect(g.spread[k]).toBe(0);
      }
    }
  });

  it("average of good+bad lands mid (contested), not at an extreme", () => {
    const f = combineStandardRasters([good(), bad()], GRID, "average");
    for (let k = 0; k < COLS * ROWS; k++) {
      expect(f.mean[k]).toBe(50);
      expect(f.spread[k]).toBe(40); // full split, above CONTEST_SPREAD
    }
    expect(CONTEST_SPREAD).toBeLessThan(40);
  });

  it("multiply is AND-like: never above the average on the same input", () => {
    const layers = [good(), mid(), bad()];
    const avg = combineStandardRasters(layers, GRID, "average");
    const mul = combineStandardRasters(layers, GRID, "multiply");
    for (let k = 0; k < COLS * ROWS; k++) {
      expect(mul.mean[k]).toBeLessThanOrEqual(avg.mean[k] + 1e-9);
    }
  });

  it("multiply: one known-zero layer zeroes the cell (strict, documented)", () => {
    const zero: AggregateInput = { raster: mkRaster(() => 0), weight: 1 };
    const f = combineStandardRasters([good(), zero], GRID, "multiply");
    for (let k = 0; k < COLS * ROWS; k++) expect(f.mean[k]).toBe(0);
  });

  it("overlay: unanimous good stays green-side, unanimous bad red-side", () => {
    const g = combineStandardRasters([good(), good()], GRID, "overlay");
    const b = combineStandardRasters([bad(), bad()], GRID, "overlay");
    for (let k = 0; k < COLS * ROWS; k++) {
      expect(g.mean[k]).toBeGreaterThan(50);
      expect(b.mean[k]).toBeLessThan(50);
    }
  });
});

describe("combine: weights", () => {
  it("weight 0 excludes the layer everywhere (every mode)", () => {
    for (const mode of MODES) {
      const f = combineStandardRasters([good(), { ...bad(), weight: 0 }], GRID, mode);
      for (let k = 0; k < COLS * ROWS; k++) {
        expect(f.known[k]).toBe(1);
      }
      // Same as the good layer alone.
      const solo = combineStandardRasters([good()], GRID, mode);
      for (let k = 0; k < COLS * ROWS; k++) {
        expect(f.mean[k]).toBe(solo.mean[k]);
      }
    }
  });

  it("weight changes re-render: shifting weight moves the average", () => {
    const low = combineStandardRasters([good(3), bad(1)], GRID, "average");
    const high = combineStandardRasters([good(1), bad(3)], GRID, "average");
    expect(low.mean[0]).toBe(70);
    expect(high.mean[0]).toBe(30);
    expect(low.mean[0]).not.toBe(high.mean[0]);
  });

  it("weight changes re-render the overlay coats too", () => {
    const a = combineStandardRasters([good(2), bad(1)], GRID, "overlay");
    const b = combineStandardRasters([good(1), bad(2)], GRID, "overlay");
    expect(a.mean[0]).not.toBe(b.mean[0]);
    expect(a.mean[0]).toBeGreaterThan(b.mean[0]);
  });

  it("non-conforming grids never blend in silently", () => {
    const other: AggregateInput = {
      raster: {
        cols: COLS + 1,
        rows: ROWS,
        bbox: { ...UNIT },
        step_m: null,
        bytes: new Uint8Array((COLS + 1) * ROWS).fill(100),
      },
      weight: 5,
    };
    const f = combineStandardRasters([mid(), other], GRID, "average");
    for (let k = 0; k < COLS * ROWS; k++) {
      expect(f.mean[k]).toBe(50); // the 100-valued intruder ignored
      expect(f.known[k]).toBe(1);
    }
  });
});

describe("combine: nodata honesty", () => {
  it("unknown layers never drag the average: 100 + unknown = 100", () => {
    const unknown: AggregateInput = {
      raster: mkRaster(() => STANDARD_UNKNOWN),
      weight: 1,
    };
    for (const mode of MODES) {
      const f = combineStandardRasters(
        [{ raster: mkRaster(() => 100), weight: 1 }, unknown],
        GRID,
        mode,
      );
      for (let k = 0; k < COLS * ROWS; k++) {
        expect(f.mean[k]).toBe(100);
        expect(f.known[k]).toBe(1);
      }
    }
  });

  it("cells no layer covers stay unknown and render transparent", () => {
    const left: AggregateInput = {
      raster: mkRaster((ix) => (ix < COLS / 2 ? 80 : STANDARD_UNKNOWN)),
      weight: 1,
    };
    const right: AggregateInput = {
      raster: mkRaster((ix) => (ix >= COLS / 2 ? 80 : STANDARD_UNKNOWN)),
      weight: 1,
    };
    // Knock out one cell in BOTH layers: true coverage hole.
    left.raster.bytes[0] = STANDARD_UNKNOWN;
    right.raster.bytes[0] = STANDARD_UNKNOWN;
    for (const mode of MODES) {
      const f = combineStandardRasters([left, right], GRID, mode);
      expect(Number.isNaN(f.mean[0])).toBe(true);
      expect(f.known[0]).toBe(0);
      // Neighbours with exactly one known layer read that layer, not
      // a diluted half.
      expect(f.mean[1]).toBe(80);
      const rgba = aggregateToRgba(f);
      expect(rgba[3]).toBe(0); // hole: transparent, never mid-orange
      expect(rgba[1 * 4 + 3]).toBe(AGREE_ALPHA);
    }
  });

  it("all-unknown input yields an all-transparent field", () => {
    const f = combineStandardRasters(
      [{ raster: mkRaster(() => STANDARD_UNKNOWN), weight: 1 }],
      GRID,
      "average",
    );
    const rgba = aggregateToRgba(f);
    for (let k = 0; k < COLS * ROWS; k++) {
      expect(Number.isNaN(f.mean[k])).toBe(true);
      expect(rgba[k * 4 + 3]).toBe(0);
    }
  });

  it("empty input renders nothing (no faked coverage)", () => {
    const f = combineStandardRasters([], GRID, "average");
    const rgba = aggregateToRgba(f);
    expect([...rgba].every((v, i) => (i % 4 === 3 ? v === 0 : true))).toBe(true);
  });
});

describe("agreement coloring", () => {
  it("unanimous good reads green, unanimous bad reads red", () => {
    const [r, g, b] = agreementColorFor(90, 0);
    expect(g).toBeGreaterThan(r);
    expect(g).toBeGreaterThan(b);
    const [r2, g2] = agreementColorFor(10, 0);
    expect(r2).toBeGreaterThan(g2);
  });

  it("middling mean reads orange-ish (red high, green mid, blue low)", () => {
    const [r, g, b] = agreementColorFor(50, 0);
    expect(r).toBeGreaterThan(200);
    expect(g).toBeGreaterThan(100);
    expect(g).toBeLessThan(r);
    expect(b).toBeLessThan(60);
  });

  it("disagreement tints a high mean toward orange but keeps green (capped, #823)", () => {
    const calm = agreementColorFor(90, 0);
    const split = agreementColorFor(90, 40);
    // Contested: red-green gap shrinks toward the orange balance.
    expect(Math.abs(split[0] - split[1])).toBeLessThan(Math.abs(calm[0] - calm[1]));
    // Capped pull: a split high cell keeps a green tint instead of
    // flattening to the middling cell's pure orange (old behavior).
    expect(split[1]).toBeGreaterThan(split[0]);
    expect(split).not.toEqual(agreementColorFor(50, 0));
  });

  it("ramp endpoints match the documented brand colors", () => {
    expect(agreementColorFor(100, 0)).toEqual([22, 163, 74]);
    expect(agreementColorFor(0, 0)).toEqual([220, 38, 38]);
  });
});

describe("contested-pull cap (#823)", () => {
  it("even maximal spread keeps most of the ramp color", () => {
    expect(CONTEST_MAX_PULL).toBe(0.28);
    expect(CONTEST_SPREAD).toBe(35);
    // Endpoints pulled 28% toward orange: exact pins of the cap.
    const high = agreementColorFor(100, 1000);
    expect(high[0]).toBeCloseTo(22 + (245 - 22) * 0.28, 6);
    expect(high[1]).toBeCloseTo(163 + (158 - 163) * 0.28, 6);
    expect(high[2]).toBeCloseTo(74 + (11 - 74) * 0.28, 6);
    const low = agreementColorFor(0, 1000);
    expect(low[0]).toBeCloseTo(220 + (245 - 220) * 0.28, 6);
    expect(low[1]).toBeCloseTo(38 + (158 - 38) * 0.28, 6);
    expect(low[2]).toBeCloseTo(38 + (11 - 38) * 0.28, 6);
  });

  it("spreads at or above CONTEST_SPREAD * CONTEST_MAX_PULL hit the cap", () => {
    const capSpread = CONTEST_SPREAD * CONTEST_MAX_PULL; // 9.8
    expect(agreementColorFor(100, capSpread)).toEqual(agreementColorFor(100, 40));
    expect(agreementColorFor(0, capSpread)).toEqual(agreementColorFor(0, 40));
    // Below the cap, higher spread pulls monotonically closer to orange.
    const lowSpread = agreementColorFor(100, 3);
    const highSpread = agreementColorFor(100, 40);
    expect(highSpread[0]).toBeGreaterThan(lowSpread[0]);
  });

  it("Tallinn-viewport fixture still spans green->red at high spread", () => {
    // Measured on real served data 2026-09-26 (Tallinn bbox
    // 24.55/59.35-24.95/59.55, 115 feeds, default weights, average
    // mode): scale min 42.27 / max 82.05, spread min 18.9 / p50 29.2.
    const scale: ViewportScale = { min: 42.27, max: 82.05 };
    const best = agreementColorFor(82.05, 23.49, scale);
    expect(best[1]).toBeGreaterThan(best[0]); // best visible: green
    const worst = agreementColorFor(42.27, 31.53, scale);
    expect(worst[0]).toBeGreaterThan(worst[1]); // worst visible: red
    // Middle of the viewport stays orange-ish (tint, not endpoint).
    const mid = agreementColorFor(60, 29, scale);
    const dOrange = Math.hypot(
      mid[0] - AGREE_ORANGE[0],
      mid[1] - AGREE_ORANGE[1],
      mid[2] - AGREE_ORANGE[2],
    );
    expect(dOrange).toBeLessThan(40);
  });

  it("Tallinn realistic distribution: outliers + bulk 55..68 + spread 19..35 has crisp green/red IQR contrast", () => {
    // Realistic Tallinn viewport: 200 land cells with a few extreme
    // outliers (12..20 and 88..95) plus 190 residential bulk cells in
    // 55..68 and spreads across 19..35.
    const n = 200;
    const mean = new Float64Array(n);
    const spread = new Float64Array(n);
    // 5 low outliers, 190 bulk cells evenly spanning 55..68, 5 high outliers.
    for (let i = 0; i < 5; i++) {
      mean[i] = 15 + i;
      spread[i] = 33 + (i % 3);
    }
    for (let i = 0; i < 190; i++) {
      mean[5 + i] = 55 + (i / 189) * 13; // 55..68
      spread[5 + i] = 19 + ((i * 7) % 17); // 19..35
    }
    for (let i = 0; i < 5; i++) {
      mean[195 + i] = 88 + i * 1.5;
      spread[195 + i] = 20 + (i % 4);
    }

    const scale = viewportScaleFor({ mean, spread });
    expect(scale).not.toBeNull();
    // p5/p95 rejects the 5-cell extreme tails on each side.
    expect(scale!.min).toBeGreaterThan(54);
    expect(scale!.max).toBeLessThan(69);
    expect(scale!.spreadLow).toBeDefined();
    expect(scale!.spreadHigh).toBeDefined();
    expect(scale!.spreadHigh!).toBeGreaterThan(scale!.spreadLow!);

    // Tails clamp cleanly to 0 and 100.
    expect(recalibratedMean(15, scale)).toBe(0);
    expect(recalibratedMean(94, scale)).toBe(100);

    // Upper quartile (p75 of bulk ≈ 64.75) reads clearly green (g > r + 15).
    const q3 = agreementColorFor(64.75, 29, scale);
    expect(q3[1]).toBeGreaterThan(q3[0] + 15);

    // Lower quartile (p25 of bulk ≈ 58.25) reads clearly red (r > g + 30).
    const q1 = agreementColorFor(58.25, 29, scale);
    expect(q1[0]).toBeGreaterThan(q1[1] + 30);

    // High RGB color distance between Q1 and Q3 (no orange-wash monotony).
    const iqrDist = Math.hypot(q3[0] - q1[0], q3[1] - q1[1], q3[2] - q1[2]);
    expect(iqrDist).toBeGreaterThan(100);
  });

  it("viewportScaleFor keeps raw min/max for small synthetic grids (< 20 cells)", () => {
    const mean = new Float64Array([10, 50, 52, 54, 56, 95]);
    const spread = new Float64Array([5, 10, 15, 20, 25, 30]);
    const s = viewportScaleFor({ mean, spread });
    expect(s).toEqual({ min: 10, max: 95 });
  });
});

describe("hover readback + grid helper", () => {
  it("sampleAggregate reads the cell, null on nodata or outside", () => {
    const f = combineStandardRasters([good(), bad()], GRID, "average");
    const hit = sampleAggregate(f, 0.5, 0.5);
    expect(hit).not.toBeNull();
    expect(hit?.score).toBe(50);
    expect(hit?.known).toBe(2);
    expect(sampleAggregate(f, 5, 5)).toBeNull();
    const hole = combineStandardRasters(
      [{ raster: mkRaster(() => STANDARD_UNKNOWN), weight: 1 }],
      GRID,
      "average",
    );
    expect(sampleAggregate(hole, 0.5, 0.5)).toBeNull();
  });
});

describe("viewport recalibration (#819)", () => {
  const grad = (): AggregateField =>
    combineStandardRasters(
      [
        { raster: mkRaster((ix) => 60 + ix * 4), weight: 1 }, // 60..88 W-E
        { raster: mkRaster(() => 70), weight: 1 },
      ],
      GRID,
      "average",
    );

  it("viewportScaleFor spans the finite means, ignoring nodata", () => {
    const f = grad();
    const s = viewportScaleFor(f);
    expect(s).not.toBeNull();
    // Column means run (60+70)/2 .. (88+70)/2 = 65..79.
    expect(s?.min).toBeCloseTo(65, 9);
    expect(s?.max).toBeCloseTo(79, 9);
  });

  it("viewportScaleFor is null when nothing is known", () => {
    const hole = combineStandardRasters(
      [{ raster: mkRaster(() => STANDARD_UNKNOWN), weight: 1 }],
      GRID,
      "average",
    );
    expect(viewportScaleFor(hole)).toBeNull();
  });

  it("recalibratedMean maps best visible to 100 and worst to 0", () => {
    const scale: ViewportScale = { min: 65, max: 79 };
    expect(recalibratedMean(79, scale)).toBe(100);
    expect(recalibratedMean(65, scale)).toBe(0);
    expect(recalibratedMean(72, scale)).toBeCloseTo(50, 9);
  });

  it("uniform viewports keep the absolute value (no flip to orange)", () => {
    expect(recalibratedMean(80, { min: 80, max: 80 })).toBe(80);
    expect(recalibratedMean(80, null)).toBe(80);
    expect(recalibratedMean(80, undefined)).toBe(80);
  });

  it("best visible cell reads green, worst reads red — even in a narrow band", () => {
    const scale: ViewportScale = { min: 65, max: 79 };
    const [br, bg] = agreementColorFor(79, 0, scale);
    expect(bg).toBeGreaterThan(br); // best visible: green
    const [wr, wg] = agreementColorFor(65, 0, scale);
    expect(wr).toBeGreaterThan(wg); // worst visible: red
  });

  it("recalibrated paint spans the ramp: worst red, best green", () => {
    const f = grad();
    const rgba = aggregateToRgba(f, viewportScaleFor(f));
    // West column (worst visible) reads red-dominant, east (best)
    // green-dominant — a narrow absolute band still spans the ramp.
    const west = 0 * 4;
    const east = (COLS - 1) * 4;
    expect(rgba[west]).toBeGreaterThan(rgba[west + 1]);
    expect(rgba[east + 1]).toBeGreaterThan(rgba[east]);
    expect(rgba[west + 3]).toBe(AGREE_ALPHA);
    expect(rgba[east + 3]).toBe(AGREE_ALPHA);
  });

  it("nodata stays transparent under recalibration, never an endpoint", () => {
    const left: AggregateInput = {
      raster: mkRaster((ix) => (ix < COLS / 2 ? 80 : STANDARD_UNKNOWN)),
      weight: 1,
    };
    const f = combineStandardRasters([left], GRID, "average");
    const rgba = aggregateToRgba(f, viewportScaleFor(f));
    const hole = ((ROWS - 1) * COLS + (COLS - 1)) * 4;
    expect(rgba[hole + 3]).toBe(0);
  });

  it("capped spread tints a best-visible cell but keeps it green (#823)", () => {
    // Best visible cell with full disagreement keeps a green tint
    // instead of flattening to orange (old behavior) — the spread pull
    // still uses raw goodness points, only its maximum is capped.
    const best = agreementColorFor(79, 40, { min: 65, max: 79 });
    expect(best[1]).toBeGreaterThan(best[0]);
    expect(best).not.toEqual(agreementColorFor(50, 0));
  });

  it("omitting the scale keeps absolute colors (existing callers)", () => {
    const f = combineStandardRasters([good()], GRID, "average");
    const rgba = aggregateToRgba(f);
    expect(rgba[3]).toBe(AGREE_ALPHA);
    expect([rgba[0], rgba[1], rgba[2]]).toEqual(
      agreementColorFor(90, 0).map((v) => Math.round(v)),
    );
  });
});

describe("open-water mask (#821)", () => {
  // East half of the grid reads as water; west half is land.
  const water = (): Uint8Array => {
    const m = new Uint8Array(COLS * ROWS);
    for (let iy = 0; iy < ROWS; iy++) {
      for (let ix = COLS / 2; ix < COLS; ix++) m[iy * COLS + ix] = 1;
    }
    return m;
  };

  it("viewportScaleFor ignores water extremes", () => {
    // Water column scores 0 (would anchor red); land runs 65..79.
    const f = combineStandardRasters(
      [
        {
          raster: mkRaster((ix) => (ix < COLS / 2 ? 60 + ix * 4 : 0)),
          weight: 1,
        },
        { raster: mkRaster(() => 70), weight: 1 },
      ],
      GRID,
      "average",
    );
    const s = viewportScaleFor(f, water());
    // Land columns run (60+70)/2 .. (72+70)/2 = 65..71; the water
    // column's 35 ((0+70)/2) must not anchor the scale.
    expect(s?.min).toBeCloseTo(65, 9);
    expect(s?.max).toBeCloseTo(71, 9);
  });

  it("water paints fixed blue, land still spans the ramp", () => {
    const f = combineStandardRasters([good()], GRID, "average");
    const rgba = aggregateToRgba(f, viewportScaleFor(f, water()), water());
    const sea = (COLS - 1) * 4;
    expect([rgba[sea], rgba[sea + 1], rgba[sea + 2]]).toEqual([59, 130, 246]);
    expect(rgba[sea + 3]).toBe(AGREE_ALPHA);
    // West (land) column still paints the ramp, not blue.
    expect([rgba[0], rgba[1], rgba[2]]).not.toEqual([59, 130, 246]);
  });

  it("sampleAggregate flags water instead of scoring it", () => {
    const f = combineStandardRasters([good()], GRID, "average");
    const wet = sampleAggregate(f, 0.99, 0.5, water());
    expect(wet?.water).toBe(true);
    expect(wet && Number.isNaN(wet.score)).toBe(true);
    const dry = sampleAggregate(f, 0.01, 0.5, water());
    expect(dry?.water).toBe(false);
    expect(dry?.score).toBe(90);
    // No mask: legacy shape, water false.
    const legacy = sampleAggregate(f, 0.99, 0.5);
    expect(legacy?.water).toBe(false);
  });
});

describe("hover readback + grid helper", () => {
  it("aggregateGridFor preserves aspect and stays capped", () => {
    const g = aggregateGridFor(UNIT);
    expect(g.cols).toBeLessThanOrEqual(200);
    expect(g.rows).toBeGreaterThan(0);
    expect(g.rows).toBeLessThanOrEqual(512);
    // Estonia spans more E-W km than N-S: rows < cols, aspect kept.
    const estonia: BBoxLike = { minlon: 21.5, minlat: 57.5, maxlon: 28.5, maxlat: 60 };
    const e = aggregateGridFor(estonia);
    expect(e.rows).toBeLessThan(e.cols);
    expect(e.rows / e.cols).toBeCloseTo(276 / 405, 1);
  });
});
