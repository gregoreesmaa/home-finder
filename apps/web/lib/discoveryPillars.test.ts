import { describe, expect, it } from "vitest";
import type { BuiltRaster } from "./aggregateBuild";
import { LAYERS, type BBoxLike, type LayerId } from "./layers";
import { STANDARD_UNKNOWN, type StandardRaster } from "./standardRaster";
import {
  DEFAULT_PILLAR_WEIGHTS,
  DISCOVERY_LAYER_IDS,
  DISCOVERY_PILLARS,
  DISCOVERY_PILLAR_DEFS,
  DISCOVERY_PRESETS,
  HAZARD_FLOOR_LAYERS,
  INVERTED_DISCOVERY_LAYERS,
  REGRET_WATCH,
  combineDiscoveryPillars,
  inspectDiscoveryCell,
  type DiscoveryPillarId,
} from "./discoveryPillars";

const TEST_BBOX: BBoxLike = {
  minlon: 24.6,
  minlat: 59.35,
  maxlon: 24.9,
  maxlat: 59.5,
};

function makeGrid(cols: number, rows: number) {
  return { cols, rows, bbox: TEST_BBOX };
}

function makeRaster(
  id: LayerId,
  cols: number,
  rows: number,
  values: number[],
  bbox: BBoxLike = TEST_BBOX,
): BuiltRaster {
  const bytes = new Uint8Array(cols * rows);
  for (let i = 0; i < cols * rows; i++) {
    bytes[i] = values[i] ?? STANDARD_UNKNOWN;
  }
  const raster: StandardRaster = {
    cols,
    rows,
    bbox: { ...bbox },
    step_m: null,
    bytes,
  };
  return { id, raster };
}

function zeroWeights(): Record<DiscoveryPillarId, number> {
  return {
    transit: 0,
    essentials: 0,
    green: 0,
    quiet: 0,
    streetscape: 0,
    family: 0,
    mobility: 0,
  };
}

describe("discoveryPillars registry integrity", () => {
  it("registers every pillar, hazard floor, and regret watch LayerId in LAYERS", () => {
    const validIds = new Set<string>(LAYERS.map((l) => l.id));

    expect(DISCOVERY_PILLAR_DEFS.map((d) => d.id)).toEqual([...DISCOVERY_PILLARS]);
    const transitPillar = DISCOVERY_PILLAR_DEFS.find((d) => d.id === "transit");
    expect(transitPillar?.layers[0]).toBe("transitconn");

    const seenPillarLayers = new Set<LayerId>();
    for (const def of DISCOVERY_PILLAR_DEFS) {
      expect(def.layers.length).toBeGreaterThan(0);
      for (const id of def.layers) {
        expect(validIds.has(id), `pillar ${def.id} layer "${id}" missing from LAYERS`).toBe(
          true,
        );
        expect(
          seenPillarLayers.has(id),
          `layer "${id}" duplicated across discovery pillars`,
        ).toBe(false);
        seenPillarLayers.add(id);
      }
    }

    for (const id of HAZARD_FLOOR_LAYERS) {
      expect(validIds.has(id), `hazard floor layer "${id}" missing from LAYERS`).toBe(true);
    }

    for (const item of REGRET_WATCH) {
      expect(validIds.has(item.id), `regret watch layer "${item.id}" missing from LAYERS`).toBe(
        true,
      );
      expect(item.warning.length).toBeGreaterThan(0);
      expect(item.threshold).toBeGreaterThan(0);
      expect(item.threshold).toBeLessThanOrEqual(100);
    }

    for (const id of DISCOVERY_LAYER_IDS) {
      expect(validIds.has(id), `DISCOVERY_LAYER_IDS entry "${id}" missing from LAYERS`).toBe(
        true,
      );
    }
    expect(new Set(DISCOVERY_LAYER_IDS).size).toBe(DISCOVERY_LAYER_IDS.length);
  });

  it("exposes all 5 required presets with valid weights", () => {
    expect(DISCOVERY_PRESETS.map((p) => p.id)).toEqual([
      "balanced",
      "tondi_pearl",
      "family",
      "carfree",
      "quiet_green",
    ]);
    for (const preset of DISCOVERY_PRESETS) {
      for (const p of DISCOVERY_PILLARS) {
        expect(preset.weights[p]).toBeGreaterThan(0);
      }
      expect(preset.pearlSynergy).toBeGreaterThanOrEqual(0);
    }
  });
});

describe("combineDiscoveryPillars", () => {
  it("prevents an 8-layer pillar from drowning a 2-layer pillar (hierarchical roll-up)", () => {
    const grid = makeGrid(2, 1);
    const eightEssentialLayers: LayerId[] = [
      "grocery",
      "poi_pharmacy",
      "thirdplace",
      "culture",
      "postal",
      "libraries",
      "sport_hall",
      "sport_pool",
    ];
    const twoGreenLayers: LayerId[] = ["parks", "sport_field"];

    const built: BuiltRaster[] = [
      ...eightEssentialLayers.map((id) => makeRaster(id, 2, 1, [100, 100])),
      ...twoGreenLayers.map((id) => makeRaster(id, 2, 1, [20, 20])),
    ];

    const weights = { ...zeroWeights(), essentials: 1, green: 1 };
    const result = combineDiscoveryPillars(built, grid, weights, {
      pearlSynergy: 0,
      hazardFloor: false,
    });

    // Essentials pillar = 0.75 * 100 + 0.25 * 100 = 100; Green pillar = 20.
    // Equal pillar weights -> exact 60, NOT flat 10-layer average 84.
    expect(result.pillarMeans.essentials[0]).toBeCloseTo(100, 6);
    expect(result.pillarMeans.green[0]).toBeCloseTo(20, 6);
    expect(result.field.mean[0]).toBeCloseTo(60, 6);
    expect(result.field.known[0]).toBe(10);
    expect(result.activeLayerCount).toBe(10);
  });

  it("applies Tondi-style multimodal hub convergence bonus when >= 3 transit layers >= 65", () => {
    const grid = makeGrid(3, 1);
    // Cell 0: 4 transit layers all at 75 -> hubHits = 4, gets convergence boost
    // Cell 1: 2 transit layers at 75, 2 unknown -> same base mean 75, hubHits = 2, no boost
    // Cell 2: 5 transit layers all at 98 -> boost clamped <= 100
    const built: BuiltRaster[] = [
      makeRaster("transit", 3, 1, [75, 75, 98]),
      makeRaster("gtfsstops", 3, 1, [75, 75, 98]),
      makeRaster("busmesh", 3, 1, [75, STANDARD_UNKNOWN, 98]),
      makeRaster("delay-morning", 3, 1, [75, STANDARD_UNKNOWN, 98]),
      makeRaster("delay-evening", 3, 1, [STANDARD_UNKNOWN, STANDARD_UNKNOWN, 98]),
    ];

    const weights = { ...zeroWeights(), transit: 1 };
    const result = combineDiscoveryPillars(built, grid, weights, {
      pearlSynergy: 0,
      hazardFloor: false,
    });

    expect(result.pillarMeans.transit[1]).toBeCloseTo(75, 6);
    expect(result.pillarMeans.transit[0]).toBeGreaterThan(75);
    expect(result.pillarMeans.transit[0]).toBeLessThanOrEqual(85);
    expect(result.pillarMeans.transit[2]).toBe(100);
  });

  it("rewards distinct daily essentials coverage over a single-category spike", () => {
    const grid = makeGrid(2, 1);
    // Cell 0: 4 essentials all at 60 (mean 60, diversity 100 -> 0.75*60 + 0.25*100 = 70)
    // Cell 1: 1 essential at 100, 3 at 46.67~47 (mean 60.25, diversity 25 -> 0.75*60.25 + 0.25*25 = 51.4375)
    const built: BuiltRaster[] = [
      makeRaster("grocery", 2, 1, [60, 100]),
      makeRaster("poi_pharmacy", 2, 1, [60, 47]),
      makeRaster("culture", 2, 1, [60, 47]),
      makeRaster("thirdplace", 2, 1, [60, 47]),
    ];

    const weights = { ...zeroWeights(), essentials: 1 };
    const result = combineDiscoveryPillars(built, grid, weights, {
      pearlSynergy: 0,
      hazardFloor: false,
    });

    expect(result.pillarMeans.essentials[0]).toBeCloseTo(70, 5);
    expect(result.pillarMeans.essentials[1]).toBeLessThan(55);
    expect(result.pillarMeans.essentials[0]).toBeGreaterThan(
      result.pillarMeans.essentials[1],
    );
  });

  it("boosts multi-pillar convergence with Pearl Synergy over single-pillar spikes", () => {
    const grid = makeGrid(2, 1);
    // 4 active pillars with equal weights = 1:
    // Cell 0 (pearl): all 4 pillars = 72 -> baseMean = 72, convergent = 4 -> boost = min(12, 2*4)*0.5 = +4 -> 76
    // Cell 1 (spiky): 2 pillars = 94, 2 pillars = 50 -> baseMean = 72, convergent = 2 -> boost = 0 -> 72
    const built: BuiltRaster[] = [
      makeRaster("transit", 2, 1, [72, 94]),
      makeRaster("parks", 2, 1, [72, 94]),
      makeRaster("noise", 2, 1, [72, 50]),
      makeRaster("ehis_school", 2, 1, [72, 50]),
    ];

    const weights = {
      ...zeroWeights(),
      transit: 1,
      green: 1,
      quiet: 1,
      family: 1,
    };
    const result = combineDiscoveryPillars(built, grid, weights, {
      pearlSynergy: 0.5,
      hazardFloor: false,
    });

    expect(result.field.mean[0]).toBeCloseTo(76, 6);
    expect(result.field.mean[1]).toBeCloseTo(72, 6);
    expect(result.field.mean[0]).toBeGreaterThan(result.field.mean[1]);
    // Spread is 0 on the balanced pearl, > 0 on the spiky cell
    expect(result.field.spread[0]).toBeCloseTo(0, 6);
    expect(result.field.spread[1]).toBeCloseTo(22, 6);
  });

  it("dampens cells with severe Seveso/odor hazard via Objective Hazard Floor even when all pillars are 95", () => {
    const grid = makeGrid(3, 1);
    // All 4 active pillars score 95 across all 3 cells -> baseMean = 95, with pearlSynergy 0.5 -> 99
    // Cell 0: seveso = 0 (severe hazard) -> multiplier = 0.55 -> 99 * 0.55 = 54.45
    // Cell 1: odorsrc = 14 (moderate-severe hazard) -> multiplier = 0.55 + 0.45 * (14/35) = 0.73 -> 99 * 0.73 = 72.27
    // Cell 2: seveso = 80, odorsrc = 90 (safe) -> no dampening -> 99
    const built: BuiltRaster[] = [
      makeRaster("transit", 3, 1, [95, 95, 95]),
      makeRaster("parks", 3, 1, [95, 95, 95]),
      makeRaster("ehis_school", 3, 1, [95, 95, 95]),
      makeRaster("walkability", 3, 1, [95, 95, 95]),
      makeRaster("seveso", 3, 1, [0, 80, 80]),
      makeRaster("odorsrc", 3, 1, [90, 14, 90]),
    ];

    const weights = {
      ...zeroWeights(),
      transit: 1,
      green: 1,
      family: 1,
      mobility: 1,
    };

    const withFloor = combineDiscoveryPillars(built, grid, weights, {
      pearlSynergy: 0.5,
      hazardFloor: true,
    });
    expect(withFloor.field.mean[0]).toBeCloseTo(99 * 0.55, 5);
    expect(withFloor.field.mean[1]).toBeCloseTo(99 * (0.55 + 0.45 * (14 / 35)), 5);
    expect(withFloor.field.mean[2]).toBeCloseTo(99, 5);

    const withoutFloor = combineDiscoveryPillars(built, grid, weights, {
      pearlSynergy: 0.5,
      hazardFloor: false,
    });
    expect(withoutFloor.field.mean[0]).toBeCloseTo(99, 5);
  });

  it("preserves strict nodata honesty when no active layer covers a cell", () => {
    const grid = makeGrid(2, 1);
    const built: BuiltRaster[] = [
      makeRaster("parks", 2, 1, [80, STANDARD_UNKNOWN]),
      makeRaster("seveso", 2, 1, [90, 10]), // hazard-only, not in active pillars
    ];

    const weights = { ...zeroWeights(), green: 1 };
    const result = combineDiscoveryPillars(built, grid, weights);

    expect(result.field.mean[0]).toBeCloseTo(80, 6);
    expect(result.field.known[0]).toBe(1);
    expect(Number.isNaN(result.field.mean[1])).toBe(true);
    expect(Number.isNaN(result.field.spread[1])).toBe(true);
    expect(result.field.known[1]).toBe(0);
  });
});

describe("inspectDiscoveryCell", () => {
  it("computes exact delta vs Tallinn median, topStrengths, regretFlags, and handles water/nodata honestly", () => {
    // 4x1 grid:
    // cell 0 (lon 24.6): land, green=40, quiet=80
    // cell 1 (lon 24.7): land, green=60, quiet=60
    // cell 2 (lon 24.8): land, green=90, quiet=20 (noise=20 triggers regret + hazard floor), seveso=10 (triggers regret)
    // cell 3 (lon 24.9): water cell (excluded from medians!) with green=100, quiet=100
    const grid = makeGrid(4, 1);
    const water = new Uint8Array([0, 0, 0, 1]);
    const built: BuiltRaster[] = [
      makeRaster("parks", 4, 1, [40, 60, 90, 100]),
      makeRaster("noise", 4, 1, [80, 60, 20, 100]),
      makeRaster("seveso", 4, 1, [90, 90, 10, 100]),
      makeRaster("ehitus", 4, 1, [15, 15, 70, 0]),
      makeRaster("transit", 4, 1, [50, 70, 88, 100]),
    ];

    const result = combineDiscoveryPillars(built, grid, DEFAULT_PILLAR_WEIGHTS, {
      pearlSynergy: 0.5,
      hazardFloor: true,
      water,
    });

    // Medians computed over land cells [0, 1, 2] only (water cell 3 excluded):
    // green: median([40, 60, 90]) = 60
    // quiet: median([80, 60, 20]) = 60
    // transit: median([50, 70, 88]) = 70
    expect(result.pillarMedians.green).toBe(60);
    expect(result.pillarMedians.quiet).toBe(60);
    expect(result.pillarMedians.transit).toBe(70);

    const titles: Record<string, string> = {
      parks: "Pargid",
      transit: "Ühistransport",
      noise: "Müra",
      seveso: "Seveso ohualad",
      ehitus: "Ehitusload",
    };

    // Inspect cell 2 (lon 24.8, lat 59.425)
    const insp = inspectDiscoveryCell(result, built, titles, 24.8, 59.425, water);
    expect(insp).not.toBeNull();
    expect(insp!.water).toBe(false);
    expect(Number.isFinite(insp!.score)).toBe(true);

    const greenPillar = insp!.pillars.find((p) => p.id === "green")!;
    expect(greenPillar.score).toBe(90);
    expect(greenPillar.median).toBe(60);
    expect(greenPillar.delta).toBe(30);

    const quietPillar = insp!.pillars.find((p) => p.id === "quiet")!;
    expect(quietPillar.score).toBe(20);
    expect(quietPillar.median).toBe(60);
    expect(quietPillar.delta).toBe(-40);

    // Top strengths sorted descending: parks (90), transit (88)
    expect(insp!.topStrengths.map((s) => s.id)).toEqual(["parks", "transit"]);
    expect(insp!.topStrengths[0]).toEqual({ id: "parks", title: "Pargid", score: 90 });

    // Regret flags sorted ascending by score (most severe first): seveso (10), noise (20), ehitus (30)
    expect(insp!.regretFlags.map((f) => f.id)).toEqual(["seveso", "noise", "ehitus"]);
    expect(insp!.regretFlags[0].score).toBe(10);
    expect(insp!.regretFlags[0].warning).toContain("Seveso");

    // Inspect water cell 3 (lon 24.9) -> water: true, NaN score, empty strengths/flags
    const waterInsp = inspectDiscoveryCell(result, built, titles, 24.9, 59.425, water);
    expect(waterInsp).not.toBeNull();
    expect(waterInsp!.water).toBe(true);
    expect(Number.isNaN(waterInsp!.score)).toBe(true);
    expect(waterInsp!.topStrengths).toEqual([]);
    expect(waterInsp!.regretFlags).toEqual([]);
    // Water cell: topWeaknesses empty, hazardPenalty null
    expect(waterInsp!.topWeaknesses).toEqual([]);
    expect(waterInsp!.hazardPenalty).toBeNull();
    expect(waterInsp!.pillars.every((p) => p.score === null && p.delta === null)).toBe(
      true,
    );

    // Out-of-bounds -> null
    expect(inspectDiscoveryCell(result, built, titles, 23.0, 59.425, water)).toBeNull();

    // Land nodata -> null
    const emptyResult = combineDiscoveryPillars([], grid, DEFAULT_PILLAR_WEIGHTS);
    expect(inspectDiscoveryCell(emptyResult, [], titles, 24.7, 59.425)).toBeNull();
  });

  it("reports bottom 4 topWeaknesses (< 55 sorted ascending) and exact hazardPenalty when hazardFloor fires", () => {
    const grid = makeGrid(2, 1);
    // Cell 0 (lon 24.6): 4 active pillars all at 80 (baseMean = 80, pearlSynergy = 0 -> preHazard = 80),
    //   plus severe seveso = 0 (multiplier = 0.55 -> afterScore = 44, pointsLost = 36)
    //   and 5 weak layers (< 55): seveso (0), floodzone (14), noise (20), cycling (32), grocery (48),
    //   plus 1 borderline layer at 55 (excluded from topWeaknesses!).
    // Cell 1 (lon 24.9): safe cell with no hazards < 35 and no layers < 55 -> hazardPenalty = null, topWeaknesses = []
    const built: BuiltRaster[] = [
      makeRaster("transit", 2, 1, [80, 80]),
      makeRaster("parks", 2, 1, [80, 80]),
      makeRaster("ehis_school", 2, 1, [80, 80]),
      makeRaster("walkability", 2, 1, [80, 80]),
      makeRaster("seveso", 2, 1, [0, 90]),
      makeRaster("odorsrc", 2, 1, [14, 90]),
      makeRaster("noise", 2, 1, [20, 80]),
      makeRaster("cycling", 2, 1, [32, 70]),
      makeRaster("grocery", 2, 1, [48, 70]),
      makeRaster("dayopen", 2, 1, [55, 70]),
    ];

    const weights = {
      ...zeroWeights(),
      transit: 1,
      green: 1,
      family: 1,
      mobility: 1,
    };

    const titles: Record<string, string> = {
      seveso: "Seveso ohuala",
      odorsrc: "Lõhnaallikad",
      noise: "Liiklusmüra",
      cycling: "Rattateed",
      grocery: "Toidupoed",
      dayopen: "Taevaavatus",
    };

    const withFloor = combineDiscoveryPillars(built, grid, weights, {
      pearlSynergy: 0,
      hazardFloor: true,
    });
    expect(withFloor.hazardFloor).toBe(true);

    // Cell 0: mobility has walkability (80) & cycling (32) -> pillar mean 56.
    // Pillars: transit=80, green=80, family=80, mobility=56 -> baseMean = (80+80+80+56)/4 = 74.
    // With seveso = 0: multiplier = 0.55 -> afterScore = 74 * 0.55 = 40.7 -> pointsLost = round(74 - 40.7) = 33.
    const insp0 = inspectDiscoveryCell(withFloor, built, titles, 24.6, 59.425);
    expect(insp0).not.toBeNull();
    expect(insp0!.score).toBeCloseTo(40.7, 5);
    expect(insp0!.hazardPenalty).toEqual({
      layerId: "seveso",
      title: "Seveso ohuala",
      score: 0,
      pointsLost: 33,
    });

    // Bottom 4 layers strictly < 55, ascending: seveso (0), odorsrc (14), noise (20), cycling (32).
    // grocery (48) is 5th so truncated; dayopen (55) is excluded (>= 55).
    expect(insp0!.topWeaknesses).toEqual([
      { id: "seveso", title: "Seveso ohuala", score: 0 },
      { id: "odorsrc", title: "Lõhnaallikad", score: 14 },
      { id: "noise", title: "Liiklusmüra", score: 20 },
      { id: "cycling", title: "Rattateed", score: 32 },
    ]);

    // Safe cell 1: no weaknesses, no hazardPenalty
    const insp1 = inspectDiscoveryCell(withFloor, built, titles, 24.9, 59.425);
    expect(insp1).not.toBeNull();
    expect(insp1!.topWeaknesses).toEqual([]);
    expect(insp1!.hazardPenalty).toBeNull();

    // When hazardFloor is disabled, hazardPenalty must be null even when seveso = 0
    const withoutFloor = combineDiscoveryPillars(built, grid, weights, {
      pearlSynergy: 0,
      hazardFloor: false,
    });
    expect(withoutFloor.hazardFloor).toBe(false);
    const inspNoFloor = inspectDiscoveryCell(withoutFloor, built, titles, 24.6, 59.425);
    expect(inspNoFloor).not.toBeNull();
    expect(inspNoFloor!.hazardPenalty).toBeNull();
    expect(inspNoFloor!.score).toBeCloseTo(74, 5);
  });

  it("inverts INVERTED_DISCOVERY_LAYERS (ehitus) consistently in combineDiscoveryPillars and inspectDiscoveryCell", () => {
    expect(INVERTED_DISCOVERY_LAYERS.has("ehitus")).toBe(true);

    const grid = makeGrid(2, 1);
    // Cell 0 (lon 24.6): heavy active construction -> raw ehitus = 85 -> inverted goodness = 15
    // Cell 1 (lon 24.9): calm area -> raw ehitus = 10 -> inverted goodness = 90
    const built: BuiltRaster[] = [makeRaster("ehitus", 2, 1, [85, 10])];
    const weights = { ...zeroWeights(), family: 1 };

    const result = combineDiscoveryPillars(built, grid, weights, {
      pearlSynergy: 0,
      hazardFloor: false,
    });

    expect(result.pillarMeans.family[0]).toBeCloseTo(15, 6);
    expect(result.pillarMeans.family[1]).toBeCloseTo(90, 6);
    expect(result.pillarMedians.family).toBeCloseTo(52.5, 6);
    expect(result.field.mean[0]).toBeCloseTo(15, 6);
    expect(result.field.mean[1]).toBeCloseTo(90, 6);

    const titles: Record<string, string> = { ehitus: "Ehitusload" };

    // Heavy construction cell: weakness + regret flag at inverted score 15, no strength
    const heavy = inspectDiscoveryCell(result, built, titles, 24.6, 59.425);
    expect(heavy).not.toBeNull();
    expect(heavy!.pillars.find((p) => p.id === "family")?.score).toBe(15);
    expect(heavy!.topStrengths).toEqual([]);
    expect(heavy!.topWeaknesses).toEqual([{ id: "ehitus", title: "Ehitusload", score: 15 }]);
    expect(heavy!.regretFlags).toEqual([
      {
        id: "ehitus",
        warning: "Aktiivne ehitustegevus ja arendussurve",
        score: 15,
      },
    ]);

    // Calm cell: strength at inverted score 90, no weakness, no regret flag
    const calm = inspectDiscoveryCell(result, built, titles, 24.9, 59.425);
    expect(calm).not.toBeNull();
    expect(calm!.pillars.find((p) => p.id === "family")?.score).toBe(90);
    expect(calm!.topStrengths).toEqual([{ id: "ehitus", title: "Ehitusload", score: 90 }]);
    expect(calm!.topWeaknesses).toEqual([]);
    expect(calm!.regretFlags).toEqual([]);
  });

  it("treats sparse-255 ehitus as 100 on known land cells while preserving NaN on nodata cells", () => {
    const grid = makeGrid(3, 1);
    // Cell 0 (lon 24.6): known land cell (parks=80, ehis_school=60), ehitus=255 -> ehitus treated as 100 -> family=(60+100)/2=80
    // Cell 1 (lon 24.75): known land cell (parks=80, ehis_school=255), ehitus=255 -> ehitus treated as 100 -> family=100
    // Cell 2 (lon 24.9): nodata cell (all active layers 255) -> stays NaN, known=0
    const built: BuiltRaster[] = [
      makeRaster("parks", 3, 1, [80, 80, STANDARD_UNKNOWN]),
      makeRaster("ehis_school", 3, 1, [60, STANDARD_UNKNOWN, STANDARD_UNKNOWN]),
      makeRaster("ehitus", 3, 1, [STANDARD_UNKNOWN, STANDARD_UNKNOWN, STANDARD_UNKNOWN]),
    ];
    const weights = { ...zeroWeights(), green: 1, family: 1 };

    const result = combineDiscoveryPillars(built, grid, weights, {
      pearlSynergy: 0,
      hazardFloor: false,
    });

    expect(result.pillarMeans.family[0]).toBeCloseTo(80, 6);
    expect(result.pillarMeans.family[1]).toBeCloseTo(100, 6);
    expect(Number.isNaN(result.pillarMeans.family[2])).toBe(true);
    expect(result.field.mean[0]).toBeCloseTo(80, 6);
    expect(result.field.mean[1]).toBeCloseTo(90, 6);
    expect(Number.isNaN(result.field.mean[2])).toBe(true);
    expect(result.field.known[2]).toBe(0);

    const titles: Record<string, string> = {
      parks: "Pargid",
      ehis_school: "Koolid",
      ehitus: "Ehitusload",
    };

    const insp0 = inspectDiscoveryCell(result, built, titles, 24.6, 59.425);
    expect(insp0).not.toBeNull();
    expect(insp0!.pillars.find((p) => p.id === "family")?.score).toBeCloseTo(80, 6);
    expect(insp0!.topStrengths[0]).toEqual({ id: "ehitus", title: "Ehitusload", score: 100 });
    expect(insp0!.regretFlags).toEqual([]);

    // Nodata cell returns null
    expect(inspectDiscoveryCell(result, built, titles, 24.9, 59.425)).toBeNull();
  });
});
