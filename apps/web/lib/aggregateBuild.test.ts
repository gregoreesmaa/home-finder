// Regression tests for #830: the split raster-build / recombine stages.
// Locks that weight/mode-only recomputes over cached rasters produce
// byte-identical math to a full rebuild, and that nodata honesty holds
// through the new pipeline.

import { describe, expect, it } from "vitest";
import {
  buildStandardRasters,
  capPointDensity,
  explainAggregateCell,
  rasterizePolygonAreas,
  recombineCached,
  resampleStandardRaster,
  toCombineInputs,
  type AggregateFeed,
  type BuiltRaster,
} from "./aggregateBuild";
import { combineStandardRasters } from "./aggregateRaster";
import {
  STANDARD_UNKNOWN,
  conformsToGrid,
  type StandardRaster,
} from "./standardRaster";
import { DEFAULT_WEIGHTS, DEFAULT_CATEGORY_MULTIPLIERS } from "./aggregateWeights";
import { ESTONIA_BBOX } from "./heatmap";
import { aggregateGridFor } from "./aggregateRaster";

const GRID = aggregateGridFor(ESTONIA_BBOX);

function feed(id: string, n: number, seed: number): AggregateFeed {
  // Deterministic pseudo-random points inside the grid bbox.
  let s = seed >>> 0;
  const rnd = () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const points = [];
  for (let i = 0; i < n; i++) {
    points.push({
      lon: GRID.bbox.minlon + rnd() * (GRID.bbox.maxlon - GRID.bbox.minlon),
      lat: GRID.bbox.minlat + rnd() * (GRID.bbox.maxlat - GRID.bbox.minlat),
    });
  }
  return { id: id as AggregateFeed["id"], points };
}

describe("buildStandardRasters", () => {
  it("returns one grid-conformant raster per usable feed", () => {
    // Real layer ids so radiusKmFor/bonusSpecFor resolve.
    const feeds = [feed("parks", 30, 1), feed("schools", 25, 2)];
    const built = buildStandardRasters(feeds, GRID);
    expect(built).toHaveLength(2);
    expect(built.map((b) => b.id)).toEqual(["parks", "schools"]);
    for (const b of built) {
      expect(conformsToGrid(b.raster, GRID)).toBe(true);
    }
  });

  it("skips feeds with no finite points, empty input builds nothing", () => {
    const bad = {
      id: "parks" as AggregateFeed["id"],
      points: [{ lon: NaN, lat: 58 }, { lon: Infinity, lat: NaN }],
    };
    expect(buildStandardRasters([bad], GRID)).toEqual([]);
    expect(buildStandardRasters([], GRID)).toEqual([]);
  });

  it("is deterministic for identical feeds+grid", () => {
    const feeds = [feed("parks", 40, 7)];
    const a = buildStandardRasters(feeds, GRID);
    const b = buildStandardRasters(feeds, GRID);
    expect(a[0].raster.bytes).toEqual(b[0].raster.bytes);
  });
});

describe("toCombineInputs", () => {
  it("applies layer x category effective weight, keeps zero entries", () => {
    const feeds = [feed("parks", 20, 3), feed("schools", 20, 4)];
    const built = buildStandardRasters(feeds, GRID);
    const inputs = toCombineInputs(
      built,
      { parks: 0, "schools": 2 },
      {},
    );
    expect(inputs).toHaveLength(2);
    // Zeroed layer stays in the inputs (combine excludes it, as before).
    expect(inputs[0].weight).toBe(0);
    expect(inputs[1].weight).toBeGreaterThan(0);
  });
});

describe("recombineCached: no-math-change", () => {
  const feeds = [feed("parks", 30, 11), feed("schools", 30, 12)];
  const weights = { ...DEFAULT_WEIGHTS };
  const multipliers = { ...DEFAULT_CATEGORY_MULTIPLIERS };

  for (const mode of ["average", "multiply", "overlay"] as const) {
    it(`matches a full rebuild for mode ${mode}`, () => {
      const cached = buildStandardRasters(feeds, GRID);
      const viaCache = recombineCached(cached, GRID, weights, multipliers, mode);
      // Full rebuild: fresh rasters + the same weights, as the old
      // inline useMemo did on every tick.
      const fresh = buildStandardRasters(feeds, GRID);
      const full = combineStandardRasters(
        toCombineInputs(fresh, weights, multipliers),
        GRID,
        mode,
      );
      expect(viaCache).not.toBeNull();
      expect(Array.from(viaCache!.mean)).toEqual(Array.from(full.mean));
      expect(Array.from(viaCache!.spread)).toEqual(Array.from(full.spread));
      expect(Array.from(viaCache!.known)).toEqual(Array.from(full.known));
    });
  }

  it("weight-zero recompute excludes the layer but keeps nodata transparent", () => {
    const cached = buildStandardRasters(feeds, GRID);
    const off = recombineCached(
      cached,
      GRID,
      { ...weights, parks: 0, "schools": 0 },
      multipliers,
      "average",
    );
    expect(off).not.toBeNull();
    // Nothing known anywhere: every cell stays NaN (transparent).
    expect(off!.mean.every((m) => Number.isNaN(m))).toBe(true);
    expect(off!.known.every((k) => k === 0)).toBe(true);
  });

  it("returns null with no built rasters", () => {
    expect(recombineCached([], GRID, weights, multipliers, "average")).toBeNull();
  });
});

describe("resampleStandardRaster + window-raster feeds", () => {
  const smallGrid = {
    cols: 4,
    rows: 4,
    bbox: { minlon: 24.0, minlat: 59.0, maxlon: 25.0, maxlat: 60.0 },
  };

  it("resamples nearest-neighbor by lon/lat and preserves STANDARD_UNKNOWN honestly", () => {
    // 2x2 source covering the west half [24.0..24.5] x [59.0..60.0]:
    // (0,0)=20, (1,0)=80, (0,1)=STANDARD_UNKNOWN, (1,1)=90
    const src: StandardRaster = {
      cols: 2,
      rows: 2,
      bbox: { minlon: 24.0, minlat: 59.0, maxlon: 24.5, maxlat: 60.0 },
      step_m: 100,
      bytes: new Uint8Array([20, 80, STANDARD_UNKNOWN, 90]),
    };
    const out = resampleStandardRaster(src, smallGrid);
    expect(conformsToGrid(out, smallGrid)).toBe(true);
    // Target ix=0 (lon=24.0) -> src sx=0; ix=1 (lon=24.333) -> src sx=1;
    // ix=2,3 (lon=24.667, 25.0) -> outside src bbox -> STANDARD_UNKNOWN.
    // Target iy=0 (lat=59.0) -> src sy=0; iy=3 (lat=60.0) -> src sy=1.
    expect(out.bytes[0 * 4 + 0]).toBe(20);
    expect(out.bytes[0 * 4 + 1]).toBe(80);
    expect(out.bytes[0 * 4 + 2]).toBe(STANDARD_UNKNOWN);
    expect(out.bytes[0 * 4 + 3]).toBe(STANDARD_UNKNOWN);
    // Nodata cell (0,1) in src must stay STANDARD_UNKNOWN (never interpolated).
    expect(out.bytes[3 * 4 + 0]).toBe(STANDARD_UNKNOWN);
    expect(out.bytes[3 * 4 + 1]).toBe(90);
    expect(out.bytes[3 * 4 + 2]).toBe(STANDARD_UNKNOWN);
  });

  it("buildStandardRasters uses prebuilt raster directly and skips all-unknown rasters", () => {
    const validRaster: StandardRaster = {
      cols: 2,
      rows: 2,
      bbox: { ...smallGrid.bbox },
      step_m: 50,
      bytes: new Uint8Array([70, 80, 90, STANDARD_UNKNOWN]),
    };
    const emptyRaster: StandardRaster = {
      cols: 2,
      rows: 2,
      bbox: { ...smallGrid.bbox },
      step_m: 50,
      bytes: new Uint8Array([
        STANDARD_UNKNOWN,
        STANDARD_UNKNOWN,
        STANDARD_UNKNOWN,
        STANDARD_UNKNOWN,
      ]),
    };
    const built = buildStandardRasters(
      [
        { id: "noise", raster: validRaster },
        { id: "parks", raster: emptyRaster },
      ],
      smallGrid,
    );
    expect(built).toHaveLength(1);
    expect(built[0].id).toBe("noise");
    expect(conformsToGrid(built[0].raster, smallGrid)).toBe(true);
    expect(built[0].raster.bytes[0]).toBe(70);
  });

  it("returns src directly in O(1) when dims match and bbox agrees within 1e-9", () => {
    const src: StandardRaster = {
      cols: smallGrid.cols,
      rows: smallGrid.rows,
      bbox: {
        minlon: smallGrid.bbox.minlon + 1e-11,
        minlat: smallGrid.bbox.minlat - 1e-11,
        maxlon: smallGrid.bbox.maxlon + 1e-11,
        maxlat: smallGrid.bbox.maxlat - 1e-11,
      },
      step_m: 100,
      bytes: new Uint8Array(smallGrid.cols * smallGrid.rows).fill(77),
    };
    const fast = resampleStandardRaster(src, smallGrid);
    expect(fast).toBe(src);

    const shifted: StandardRaster = {
      ...src,
      bbox: { ...smallGrid.bbox, minlon: smallGrid.bbox.minlon + 1e-5 },
    };
    const resampled = resampleStandardRaster(shifted, smallGrid);
    expect(resampled).not.toBe(shifted);
    expect(resampled.bytes[0]).toBe(STANDARD_UNKNOWN);
  });
});

describe("explainAggregateCell", () => {
  const bbox = { minlon: 24.0, minlat: 59.0, maxlon: 25.0, maxlat: 60.0 };
  const mkBuilt = (id: BuiltRaster["id"], value: number): BuiltRaster => ({
    id,
    raster: {
      cols: 3,
      rows: 3,
      bbox,
      step_m: null,
      bytes: new Uint8Array(9).fill(value),
    },
  });

  it("ranks top strengths (>=60) and weaknesses (<=45) by weighted impact", () => {
    const built: BuiltRaster[] = [
      mkBuilt("parks", 90), // w=1.5 -> impact = 1.5 * 40 = 60
      mkBuilt("transit", 85), // w=2.0 -> impact = 2.0 * 35 = 70 (top strength)
      mkBuilt("grocery", 70), // w=1.75 -> impact = 1.75 * 20 = 35
      mkBuilt("schools", 65), // w=1.5 -> impact = 1.5 * 15 = 22.5
      mkBuilt("noise", 20), // w=2.0 -> impact = 2.0 * 30 = 60 (top weakness)
      mkBuilt("safety", 30), // w=1.5 -> impact = 1.5 * 20 = 30
      mkBuilt("fiber", 52), // neutral (46..59) -> neither strength nor weakness
      mkBuilt("healthcare", STANDARD_UNKNOWN), // unknown -> ignored
      mkBuilt("dailyshop", 99), // zeroed below -> ignored
    ];
    const titles = {
      parks: "Pargid",
      transit: "Ühistransport",
      grocery: "Toidupoed",
      schools: "Koolid",
      noise: "Müra",
      safety: "Turvalisus",
    };
    const res = explainAggregateCell(
      built,
      titles,
      { ...DEFAULT_WEIGHTS, dailyshop: 0 },
      DEFAULT_CATEGORY_MULTIPLIERS,
      24.5,
      59.5,
      2,
    );
    expect(res).not.toBeNull();
    expect(res!.strengths.map((s) => s.id)).toEqual(["transit", "parks"]);
    expect(res!.strengths[0]).toEqual({
      id: "transit",
      title: "Ühistransport",
      score: 85,
      weight: 2,
    });
    expect(res!.weaknesses.map((w) => w.id)).toEqual(["noise", "safety"]);
    expect(res!.weaknesses[0]).toEqual({
      id: "noise",
      title: "Müra",
      score: 20,
      weight: 2,
    });
  });

  it("returns null outside the grid or when no active layer knows the cell", () => {
    const built = [mkBuilt("parks", 90)];
    expect(
      explainAggregateCell(built, {}, DEFAULT_WEIGHTS, DEFAULT_CATEGORY_MULTIPLIERS, 10, 10),
    ).toBeNull();
    expect(
      explainAggregateCell(
        built,
        {},
        { ...DEFAULT_WEIGHTS, parks: 0 },
        DEFAULT_CATEGORY_MULTIPLIERS,
        24.5,
        59.5,
      ),
    ).toBeNull();
  });
});

describe("rasterizePolygonAreas", () => {
  const grid = {
    cols: 11,
    rows: 11,
    bbox: { minlon: 24.0, minlat: 59.0, maxlon: 25.0, maxlat: 60.0 },
  };
  const rect = (
    x0: number,
    y0: number,
    x1: number,
    y1: number,
  ): [number, number][] => [
    [x0, y0],
    [x1, y0],
    [x1, y1],
    [x0, y1],
    [x0, y0],
  ];

  it("fills outside cells with outsideScore and inside cells with polygon score", () => {
    // Center square covering lon [24.25..24.75], lat [59.25..59.75]
    // On an 11x11 fencepost grid over [24..25]x[59..60], cells are at 0.1 steps:
    // inside = ix in 3..7 (24.3..24.7), iy in 3..7 (59.3..59.7).
    const r = rasterizePolygonAreas(
      [{ ring: rect(24.25, 59.25, 24.75, 59.75), score: 15 }],
      grid,
      100,
      "min",
    );
    expect(conformsToGrid(r, grid)).toBe(true);
    expect(r.bytes[0]).toBe(100); // corner (24.0, 59.0) outside
    expect(r.bytes[5 * 11 + 5]).toBe(15); // center (24.5, 59.5) inside
    expect(r.bytes[2 * 11 + 5]).toBe(100); // (24.5, 59.2) outside
    expect(r.bytes[3 * 11 + 3]).toBe(15); // (24.3, 59.3) inside
  });

  it("applies min for overlapping hazards and max for overlapping positive zones", () => {
    const outer = rect(24.15, 59.15, 24.85, 59.85);
    const inner = rect(24.35, 59.35, 24.65, 59.65);

    const hazard = rasterizePolygonAreas(
      [
        { ring: outer, score: 60 },
        { ring: inner, score: 10 },
      ],
      grid,
      90,
      "min",
    );
    expect(hazard.bytes[0]).toBe(90); // outside both
    expect(hazard.bytes[2 * 11 + 2]).toBe(60); // inside outer only (24.2, 59.2)
    expect(hazard.bytes[5 * 11 + 5]).toBe(10); // inside both -> min(60, 10) = 10

    const positive = rasterizePolygonAreas(
      [
        { ring: outer, score: 65 },
        { ring: inner, score: 92 },
      ],
      grid,
      20,
      "max",
    );
    expect(positive.bytes[0]).toBe(20); // outside both
    expect(positive.bytes[2 * 11 + 2]).toBe(65); // inside outer only
    expect(positive.bytes[5 * 11 + 5]).toBe(92); // inside both -> max(65, 92) = 92
  });

  it("culls rings outside the grid bbox quickly (handles 6,600+ polygons interactively)", () => {
    const tallinnGrid = {
      cols: 200,
      rows: 120,
      bbox: { minlon: 24.55, minlat: 59.35, maxlon: 24.96, maxlat: 59.51 },
    };
    const areas: Array<{ ring: [number, number][]; score: number }> = [];
    // 5,000 small polygons inside Tallinn + 2,000 completely outside bbox.
    for (let i = 0; i < 5000; i++) {
      const lon = 24.56 + ((i * 37) % 100) * 0.0038;
      const lat = 59.36 + ((i * 53) % 100) * 0.0014;
      areas.push({
        ring: rect(lon, lat, lon + 0.003, lat + 0.0015),
        score: i % 2 === 0 ? 40 : 20,
      });
    }
    for (let i = 0; i < 2000; i++) {
      areas.push({
        ring: rect(26.0, 58.0, 26.1, 58.1),
        score: 5,
      });
    }
    const t0 = performance.now();
    const r = rasterizePolygonAreas(areas, tallinnGrid, 90, "min");
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(500);
    expect(conformsToGrid(r, tallinnGrid)).toBe(true);
    // Out-of-bbox polygons (score 5) must never appear inside Tallinn.
    expect(r.bytes.includes(5)).toBe(false);
    // In-bbox polygons must have rasterized.
    expect(r.bytes.includes(20)).toBe(true);
    expect(r.bytes.includes(90)).toBe(true);
  });
});

describe("capPointDensity", () => {
  it("caps 20 clustered points in one 100 m cell to 3 (preferring highest a/trips) while preserving separate cells", () => {
    // 20 points clustered inside a single ~100 m cell at Tallinn latitude.
    const clustered = Array.from({ length: 20 }, (_, i) => ({
      lat: 59.4401 + i * 0.00001,
      lon: 24.7505 + i * 0.00001,
      a: i + 1,
    }));
    // 2 points in distinct cells ~500 m and ~1 km away.
    const separate = [
      { lat: 59.445, lon: 24.75, a: 0.5 },
      { lat: 59.45, lon: 24.76, a: 0.2 },
    ];
    const capped = capPointDensity([...clustered, ...separate], 100, 3);
    expect(capped).toHaveLength(5);
    const keptCluster = capped.filter((p) => p.lat < 59.442);
    expect(keptCluster).toHaveLength(3);
    expect(keptCluster.map((p) => p.a)).toEqual([20, 19, 18]);
    // Both points in separate cells are preserved.
    expect(capped.some((p) => p.lat === 59.445 && p.lon === 24.75)).toBe(true);
    expect(capped.some((p) => p.lat === 59.45 && p.lon === 24.76)).toBe(true);
  });

  it("prefers highest .trips when capping clustered transit points", () => {
    const stops = [
      { lat: 59.4401, lon: 24.7501, trips: 50 },
      { lat: 59.44011, lon: 24.75011, trips: 400 },
      { lat: 59.44012, lon: 24.75012, trips: 120 },
      { lat: 59.44013, lon: 24.75013, trips: 900 },
      { lat: 59.44014, lon: 24.75014, trips: 300 },
    ];
    const capped = capPointDensity(stops, 100, 3);
    expect(capped).toHaveLength(3);
    expect(capped.map((p) => p.trips)).toEqual([900, 400, 300]);
  });
});
