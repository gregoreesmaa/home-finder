// 7-pillar hierarchical + Pearl Synergy scoring engine for Tallinn Pearl Discovery.
//
// Aggregates high-contrast intra-Tallinn standard rasters (0..100 goodness,
// 255 = unknown) into 7 balanced preference pillars so large layer groups never
// drown small ones, adds multimodal transit hub convergence, essentials
// diversity, multi-pillar Pearl Synergy, and an objective environmental hazard
// floor. Preserves strict nodata honesty everywhere.

import type { AggregateField } from "./aggregateRaster";
import type { BuiltRaster } from "./aggregateBuild";
import type { BBoxLike, LayerId } from "./layers";
import { STANDARD_UNKNOWN, conformsToGrid, type StandardRaster } from "./standardRaster";

export const DISCOVERY_PILLARS = [
  "transit",
  "essentials",
  "green",
  "quiet",
  "streetscape",
  "family",
  "mobility",
] as const;

export type DiscoveryPillarId = (typeof DISCOVERY_PILLARS)[number];

export interface DiscoveryPillarDef {
  id: DiscoveryPillarId;
  label: string;
  shortLabel: string;
  description: string;
  layers: readonly LayerId[];
  defaultWeight: number;
}

export const DISCOVERY_PILLAR_DEFS: readonly DiscoveryPillarDef[] = [
  {
    id: "transit",
    label: "Ühistransport ja ühenduvus",
    shortLabel: "Ühistransport",
    description:
      "Bussi-, trammi- ja rongisõlmed, ümberistumisrikkus ja tipptunni hilinemised.",
    layers: [
      "transitconn",
      "transit",
      "gtfsstops",
      "busmesh",
      "delay-morning",
      "delay-evening",
    ],
    defaultWeight: 1.0,
  },
  {
    id: "essentials",
    label: "Igapäevaelu ja teenused",
    shortLabel: "Teenused",
    description:
      "Toidupoed, apteegid, kohvikud, kultuur, pakiautomaadid, raamatukogud ja sisesport.",
    layers: [
      "grocery",
      "poi_pharmacy",
      "thirdplace",
      "culture",
      "postal",
      "libraries",
      "sport_hall",
      "sport_pool",
    ],
    defaultWeight: 1.0,
  },
  {
    id: "green",
    label: "Rohelus, rajad ja vesi",
    shortLabel: "Rohelus",
    description: "Pargid, haljasalad ja spordiväljakud",
    layers: ["parks", "sport_field"],
    defaultWeight: 1.0,
  },
  {
    id: "quiet",
    label: "Vaikus, õhk ja unekvaliteet",
    shortLabel: "Vaikus ja õhk",
    description:
      "Madal liiklusmüra, vibratsioon, lennukoridorid, rahulikud rajad, lõhnaallikatest eemalolek ja vähene ärihäiring.",
    layers: [
      "noise",
      "commbleed",
      "odorsrc",
      "trailprivacy",
      "vibration",
      "lowspec",
      "flightcorr",
    ],
    defaultWeight: 1.0,
  },
  {
    id: "streetscape",
    label: "Tänavaruum, valgus ja mikrokliima",
    shortLabel: "Tänavaruum",
    description:
      "Taevaavatus, tuulekaitse, suvine jahedus, pime öötaevas, miljööväärtus ja sademevee kuivendus.",
    layers: [
      "dayopen",
      "windtunnel",
      "heritage",
      "drainage",
      "coolisland",
      "darksky",
    ],
    defaultWeight: 0.85,
  },
  {
    id: "family",
    label: "Pere, turvalisus ja stabiilsus",
    shortLabel: "Pere ja turvalisus",
    description:
      "Koolid, lasteaiad, mänguväljakud, tänavavalgustus, vähene lühiajaline üür ja ehitusrahu.",
    layers: [
      "ehis_school",
      "ehis_kindergarten",
      "manguvaljakud",
      "darkness",
      "strsat",
      "ehitus",
    ],
    defaultWeight: 0.9,
  },
  {
    id: "mobility",
    label: "Liikumisviis ja igapäevamugavus",
    shortLabel: "Liikumine",
    description:
      "Jalutatavus, rattateed, kvartali läbitavus, autoliikuvus ja kiire püsiinternet.",
    layers: [
      "walkability",
      "pedinfra",
      "cycling",
      "blockwalk",
      "carfriction",
      "shed-15-peak",
      "ookla_fixed",
    ],
    defaultWeight: 0.9,
  },
] as const;

export const DISCOVERY_PILLAR_BY_ID: Record<DiscoveryPillarId, DiscoveryPillarDef> =
  Object.fromEntries(
    DISCOVERY_PILLAR_DEFS.map((def) => [def.id, def]),
  ) as Record<DiscoveryPillarId, DiscoveryPillarDef>;

/**
 * Layers whose raw raster values increase with undesirability (e.g. `ehitus`
 * measures active construction density: higher raw = more construction) and
 * must be inverted (`100 - b`) into goodness space before scoring or inspection.
 */
export const INVERTED_DISCOVERY_LAYERS: ReadonlySet<LayerId> = new Set([
  "ehitus",
]);

/**
 * Objective baseline hazard layers that dampen a cell's final score whenever
 * any known hazard score drops below 35, regardless of personal weights.
 */
export const HAZARD_FLOOR_LAYERS: readonly LayerId[] = [
  "noise",
  "seveso",
  "odorsrc",
  "brownsoil",
] as const;

/**
 * Explicit regret/hazard warnings shown in the cell inspector whenever a
 * known layer drops below its threshold (goodness 0..100, lower = worse).
 */
export const REGRET_WATCH: ReadonlyArray<{
  id: LayerId;
  warning: string;
  threshold: number;
}> = [
  { id: "seveso", warning: "Seveso suurõnnetuse ohuala lähedus", threshold: 45 },
  { id: "noise", warning: "Kõrge liiklus- või taustamüra tase", threshold: 40 },
  { id: "odorsrc", warning: "Võimalik lõhnahäiringu allikas lähedal", threshold: 40 },
  { id: "brownsoil", warning: "Jääkreostuse või tööstuspinnase risk", threshold: 40 },
  { id: "strsat", warning: "Tihe turismimajutuse kontsentratsioon (hinnang)", threshold: 40 },
  { id: "ehitus", warning: "Aktiivne ehitustegevus ja arendussurve", threshold: 40 },
  { id: "forest", warning: "Hiljutine lageraie / võrakadu", threshold: 40 },
] as const;

/**
 * Deduplicated union of all pillar layers, hazard floor layers, and regret watch
 * layers so the discovery map only fetches ~55 high-contrast intra-Tallinn layers.
 */
export const DISCOVERY_LAYER_IDS: readonly LayerId[] = Array.from(
  new Set<LayerId>([
    ...DISCOVERY_PILLAR_DEFS.flatMap((d) => d.layers),
    ...HAZARD_FLOOR_LAYERS,
    ...REGRET_WATCH.map((r) => r.id),
  ]),
);

export const DEFAULT_PILLAR_WEIGHTS: Record<DiscoveryPillarId, number> = {
  transit: 1.0,
  essentials: 1.0,
  green: 1.0,
  quiet: 1.0,
  streetscape: 0.85,
  family: 0.9,
  mobility: 0.9,
};

export interface DiscoveryPreset {
  id: string;
  label: string;
  description: string;
  weights: Record<DiscoveryPillarId, number>;
  pearlSynergy: number;
}

export const DISCOVERY_PRESETS: readonly DiscoveryPreset[] = [
  {
    id: "balanced",
    label: "Tasakaalus (Tallinn)",
    description: "Ühtlane tasakaal kõigi 7 samba vahel Tallinna parimate taskute leidmiseks.",
    weights: { ...DEFAULT_PILLAR_WEIGHTS },
    pearlSynergy: 0.5,
  },
  {
    id: "tondi_pearl",
    label: "Ühistransport ja pärlid (Tondi-stiil)",
    description:
      "Tõstab esile mitmeliigilise ühistranspordi sõlmedest 150–400 m kaugusel asuvad mitmekülgsed taskud.",
    weights: {
      transit: 1.5,
      essentials: 1.2,
      green: 0.9,
      quiet: 0.9,
      streetscape: 0.8,
      family: 0.7,
      mobility: 1.2,
    },
    pearlSynergy: 0.85,
  },
  {
    id: "family",
    label: "Pere lastega",
    description: "Koolid, lasteaiad, mänguväljakud, liiklusohutus, vaikus ja rohelus.",
    weights: {
      transit: 0.85,
      essentials: 1.0,
      green: 1.3,
      quiet: 1.3,
      streetscape: 0.9,
      family: 1.6,
      mobility: 0.75,
    },
    pearlSynergy: 0.6,
  },
  {
    id: "carfree",
    label: "Autovaba kesklinn",
    description: "Maksimaalne jalutatavus, rattateed, ühistransport ja igapäevateenused.",
    weights: {
      transit: 1.5,
      essentials: 1.4,
      green: 0.75,
      quiet: 0.65,
      streetscape: 1.0,
      family: 0.6,
      mobility: 1.5,
    },
    pearlSynergy: 0.65,
  },
  {
    id: "quiet_green",
    label: "Vaikne ja roheline",
    description: "Maksimaalne rahu, puhas õhk, metsarajad, pargid ja avar tänavaruum.",
    weights: {
      transit: 0.6,
      essentials: 0.7,
      green: 1.6,
      quiet: 1.6,
      streetscape: 1.2,
      family: 0.85,
      mobility: 0.65,
    },
    pearlSynergy: 0.45,
  },
] as const;

export interface DiscoveryResult {
  field: AggregateField;
  pillarMeans: Record<DiscoveryPillarId, Float64Array>;
  pillarMedians: Record<DiscoveryPillarId, number | null>;
  activeLayerCount: number;
  hazardFloor: boolean;
}

function medianOf(values: number[]): number | null {
  if (values.length === 0) return null;
  values.sort((a, b) => a - b);
  const mid = Math.floor(values.length / 2);
  if (values.length % 2 === 1) return values[mid];
  return (values[mid - 1] + values[mid]) / 2;
}

function clamp100(v: number): number {
  return Math.min(100, Math.max(0, v));
}

function effectiveByte(id: LayerId, b: number, knownLandCell = false): number {
  if (b === STANDARD_UNKNOWN) {
    return knownLandCell && INVERTED_DISCOVERY_LAYERS.has(id)
      ? 100
      : STANDARD_UNKNOWN;
  }
  return INVERTED_DISCOVERY_LAYERS.has(id) ? clamp100(100 - b) : b;
}

/**
 * Combine built standard rasters through the 7-pillar hierarchical model with
 * transit hub convergence, essentials diversity, Pearl Synergy, and objective
 * hazard floor dampening.
 */
export function combineDiscoveryPillars(
  built: BuiltRaster[],
  grid: { cols: number; rows: number; bbox: BBoxLike },
  pillarWeights: Record<DiscoveryPillarId, number>,
  options?: {
    pearlSynergy?: number;
    hazardFloor?: boolean;
    water?: Uint8Array | null;
  },
): DiscoveryResult {
  const { cols, rows, bbox } = grid;
  const n = cols * rows;
  const water = options?.water ?? null;
  const pearlSynergy = options?.pearlSynergy ?? 0.5;
  const useHazardFloor = options?.hazardFloor !== false;

  // Map conforming rasters by LayerId for O(1) lookup.
  const rasterById = new Map<LayerId, StandardRaster>();
  for (const b of built) {
    if (conformsToGrid(b.raster, grid)) {
      rasterById.set(b.id, b.raster);
    }
  }

  // Determine active pillars and count distinct conforming layers in active pillars.
  const activePillars: { id: DiscoveryPillarId; weight: number }[] = [];
  const activeLayerSet = new Set<LayerId>();
  for (const def of DISCOVERY_PILLAR_DEFS) {
    const w = pillarWeights[def.id];
    if (Number.isFinite(w) && w > 0) {
      activePillars.push({ id: def.id, weight: w });
      for (const id of def.layers) {
        if (rasterById.has(id)) activeLayerSet.add(id);
      }
    }
  }

  // Track known land cells covered by at least one non-inverted active layer.
  // Sparse inverted rasters (e.g. `ehitus` writing 255 on construction-free land)
  // are treated as 100 goodness on covered land cells while remaining NaN on nodata.
  const coveredByOtherActive = new Uint8Array(n);
  for (const id of activeLayerSet) {
    if (INVERTED_DISCOVERY_LAYERS.has(id)) continue;
    const bytes = rasterById.get(id)!.bytes;
    for (let k = 0; k < n; k++) {
      if (bytes[k] !== STANDARD_UNKNOWN && !(water && water[k] === 1)) {
        coveredByOtherActive[k] = 1;
      }
    }
  }

  const pillarMeans = {} as Record<DiscoveryPillarId, Float64Array>;
  const pillarKnown = {} as Record<DiscoveryPillarId, Uint8Array>;
  const pillarMedians = {} as Record<DiscoveryPillarId, number | null>;

  // 1. Hierarchical per-pillar roll-up.
  for (const def of DISCOVERY_PILLAR_DEFS) {
    const means = new Float64Array(n).fill(NaN);
    const knownCounts = new Uint8Array(n);
    const entries: { id: LayerId; raster: StandardRaster }[] = [];
    for (const id of def.layers) {
      const r = rasterById.get(id);
      if (r) entries.push({ id, raster: r });
    }

    if (entries.length > 0) {
      const finiteLandValues: number[] = [];

      for (let k = 0; k < n; k++) {
        const isKnownLand = coveredByOtherActive[k] === 1;
        let sum = 0;
        let count = 0;
        let hubHits = 0;
        let hubSum = 0;
        let essentialHits = 0;

        for (let i = 0; i < entries.length; i++) {
          const entry = entries[i];
          const b = effectiveByte(entry.id, entry.raster.bytes[k], isKnownLand);
          if (b === STANDARD_UNKNOWN) continue;
          sum += b;
          count++;
          if (def.id === "transit" && b >= 65) {
            hubHits++;
            hubSum += b;
          } else if (def.id === "essentials" && b >= 55) {
            essentialHits++;
          }
        }

        if (count === 0) continue;
        knownCounts[k] = count;
        let score = sum / count;

        // Tondi-style multimodal hub convergence bonus: >= 3 transit layers >= 65.
        if (def.id === "transit" && hubHits >= 3) {
          const avgExcess = Math.max(0, Math.min(1, (hubSum / hubHits - 65) / 35));
          const bonus = Math.min(10, (hubHits - 2) * (2.5 + 1.5 * avgExcess));
          score = clamp100(score + bonus);
        }

        // Essentials diversity blend: 75% mean + 25% distinct coverage.
        if (def.id === "essentials") {
          const denom = Math.min(4, count);
          const diversity = clamp100((100 * essentialHits) / denom);
          score = clamp100(0.75 * score + 0.25 * diversity);
        }

        means[k] = score;
        if (!(water && water[k] === 1)) {
          finiteLandValues.push(score);
        }
      }

      pillarMedians[def.id] = medianOf(finiteLandValues);
    } else {
      pillarMedians[def.id] = null;
    }

    pillarMeans[def.id] = means;
    pillarKnown[def.id] = knownCounts;
  }

  const hazardEntries: { id: LayerId; raster: StandardRaster }[] = [];
  if (useHazardFloor) {
    for (const id of HAZARD_FLOOR_LAYERS) {
      const r = rasterById.get(id);
      if (r) hazardEntries.push({ id, raster: r });
    }
  }

  const mean = new Float64Array(n).fill(NaN);
  const spread = new Float64Array(n).fill(NaN);
  const known = new Uint16Array(n);

  if (activePillars.length > 0) {
    const applySynergy = Number.isFinite(pearlSynergy) && pearlSynergy > 0;

    for (let k = 0; k < n; k++) {
      let wSum = 0;
      let wAcc = 0;
      let layerCount = 0;
      let convergent = 0;

      for (let i = 0; i < activePillars.length; i++) {
        const { id, weight } = activePillars[i];
        const v = pillarMeans[id][k];
        if (!Number.isFinite(v)) continue;
        wSum += weight;
        wAcc += weight * v;
        layerCount += pillarKnown[id][k];
        if (v >= 70) convergent++;
      }

      if (wSum === 0 || layerCount === 0) continue;

      const baseMean = wAcc / wSum;
      let vSum = 0;
      for (let i = 0; i < activePillars.length; i++) {
        const { id, weight } = activePillars[i];
        const v = pillarMeans[id][k];
        if (!Number.isFinite(v)) continue;
        const d = v - baseMean;
        vSum += weight * d * d;
      }

      let finalScore = baseMean;

      // Pearl Synergy: boost cells where >= 3 active pillars converge at >= 70.
      if (applySynergy && convergent >= 3) {
        const boost = Math.min(12, (convergent - 2) * 4) * pearlSynergy;
        finalScore = clamp100(finalScore + boost);
      }

      // Objective Hazard Floor: dampen severe environmental hazards regardless of weights.
      if (useHazardFloor && hazardEntries.length > 0) {
        let minHazard = Infinity;
        for (let i = 0; i < hazardEntries.length; i++) {
          const entry = hazardEntries[i];
          const b = effectiveByte(entry.id, entry.raster.bytes[k]);
          if (b !== STANDARD_UNKNOWN && b < minHazard) {
            minHazard = b;
          }
        }
        if (minHazard < 35) {
          finalScore = finalScore * (0.55 + 0.45 * (minHazard / 35));
        }
      }

      mean[k] = clamp100(finalScore);
      spread[k] = Math.sqrt(vSum / wSum);
      known[k] = layerCount;
    }
  }

  return {
    field: { cols, rows, bbox: { ...bbox }, mean, spread, known },
    pillarMeans,
    pillarMedians,
    activeLayerCount: activeLayerSet.size,
    hazardFloor: useHazardFloor,
  };
}

export interface DiscoveryCellInspection {
  lon: number;
  lat: number;
  score: number;
  spread: number;
  known: number;
  water: boolean;
  pillars: {
    id: DiscoveryPillarId;
    label: string;
    shortLabel: string;
    score: number | null;
    median: number | null;
    delta: number | null;
  }[];
  topStrengths: { id: LayerId; title: string; score: number }[];
  topWeaknesses: { id: LayerId; title: string; score: number }[];
  hazardPenalty: {
    layerId: LayerId;
    title: string;
    score: number;
    pointsLost: number;
  } | null;
  regretFlags: { id: LayerId; warning: string; score: number }[];
}

function sampleRasterRawAt(r: StandardRaster, lon: number, lat: number): number | null {
  if (r.cols <= 0 || r.rows <= 0) return null;
  const spanLon = r.bbox.maxlon - r.bbox.minlon;
  const spanLat = r.bbox.maxlat - r.bbox.minlat;
  const gx = r.cols > 1 ? ((lon - r.bbox.minlon) / spanLon) * (r.cols - 1) : 0;
  const gy = r.rows > 1 ? ((lat - r.bbox.minlat) / spanLat) * (r.rows - 1) : 0;
  if (!Number.isFinite(gx) || !Number.isFinite(gy)) return null;
  const ix = Math.round(gx);
  const iy = Math.round(gy);
  if (ix < 0 || iy < 0 || ix >= r.cols || iy >= r.rows) return null;
  return r.bytes[iy * r.cols + ix];
}

function sampleEffectiveScore(
  id: LayerId,
  raster: StandardRaster,
  field: AggregateField,
  k: number,
  lon: number,
  lat: number,
  knownLandCell = false,
): number | null {
  const raw = conformsToGrid(raster, field)
    ? raster.bytes[k]
    : sampleRasterRawAt(raster, lon, lat);
  if (raw === null) return null;
  const eff = effectiveByte(id, raw, knownLandCell);
  return eff === STANDARD_UNKNOWN ? null : eff;
}

/**
 * Inspect a single (lon, lat) point on a DiscoveryResult: returns the combined
 * score, per-pillar breakdown with deltas vs. Tallinn median, top layer
 * strengths, and explicit regret/hazard warnings. Returns null outside the grid
 * or on land nodata; open-water cells report `water: true` with `NaN` score.
 */
export function inspectDiscoveryCell(
  result: DiscoveryResult,
  built: BuiltRaster[],
  titles: Record<string, string>,
  lon: number,
  lat: number,
  water?: Uint8Array | null,
): DiscoveryCellInspection | null {
  if (!Number.isFinite(lon) || !Number.isFinite(lat)) return null;
  const { cols, rows, bbox, mean, spread, known } = result.field;
  if (cols <= 0 || rows <= 0) return null;

  const spanLon = bbox.maxlon - bbox.minlon;
  const spanLat = bbox.maxlat - bbox.minlat;
  const gx = cols > 1 ? ((lon - bbox.minlon) / spanLon) * (cols - 1) : 0;
  const gy = rows > 1 ? ((lat - bbox.minlat) / spanLat) * (rows - 1) : 0;
  if (!Number.isFinite(gx) || !Number.isFinite(gy)) return null;
  const ix = Math.round(gx);
  const iy = Math.round(gy);
  if (ix < 0 || iy < 0 || ix >= cols || iy >= rows) return null;

  const k = iy * cols + ix;

  if (water && water[k] === 1) {
    return {
      lon,
      lat,
      score: NaN,
      spread: NaN,
      known: known[k],
      water: true,
      pillars: DISCOVERY_PILLAR_DEFS.map((def) => ({
        id: def.id,
        label: def.label,
        shortLabel: def.shortLabel,
        score: null,
        median: result.pillarMedians[def.id],
        delta: null,
      })),
      topStrengths: [],
      topWeaknesses: [],
      hazardPenalty: null,
      regretFlags: [],
    };
  }

  if (known[k] === 0 || !Number.isFinite(mean[k])) return null;

  const pillars = DISCOVERY_PILLAR_DEFS.map((def) => {
    const raw = result.pillarMeans[def.id][k];
    const score = Number.isFinite(raw) ? raw : null;
    const median = result.pillarMedians[def.id];
    const delta = score !== null && median !== null ? score - median : null;
    return {
      id: def.id,
      label: def.label,
      shortLabel: def.shortLabel,
      score,
      median,
      delta,
    };
  });

  const rasterById = new Map<LayerId, StandardRaster>();
  for (const b of built) {
    rasterById.set(b.id, b.raster);
  }

  const strengthCandidates: { id: LayerId; title: string; score: number }[] = [];
  const weaknessCandidates: { id: LayerId; title: string; score: number }[] = [];
  for (const [id, raster] of rasterById.entries()) {
    const s = sampleEffectiveScore(id, raster, result.field, k, lon, lat, true);
    if (s === null) continue;
    if (s >= 60) {
      strengthCandidates.push({
        id,
        title: titles[id] ?? id,
        score: s,
      });
    }
    if (s < 55) {
      weaknessCandidates.push({
        id,
        title: titles[id] ?? id,
        score: s,
      });
    }
  }
  strengthCandidates.sort(
    (a, b) => b.score - a.score || a.id.localeCompare(b.id),
  );
  weaknessCandidates.sort(
    (a, b) => a.score - b.score || a.id.localeCompare(b.id),
  );

  let hazardPenalty: DiscoveryCellInspection["hazardPenalty"] = null;
  if (result.hazardFloor) {
    let minHazard = Infinity;
    let worstHazardId: LayerId | null = null;
    for (const id of HAZARD_FLOOR_LAYERS) {
      const raster = rasterById.get(id);
      if (!raster) continue;
      const s = sampleEffectiveScore(id, raster, result.field, k, lon, lat, true);
      if (s !== null && s < minHazard) {
        minHazard = s;
        worstHazardId = id;
      }
    }
    if (worstHazardId !== null && minHazard < 35) {
      const multiplier = 0.55 + 0.45 * (minHazard / 35);
      const afterScore = mean[k];
      const preHazardScore = afterScore / multiplier;
      const pointsLost = Math.round(preHazardScore - afterScore);
      hazardPenalty = {
        layerId: worstHazardId,
        title: titles[worstHazardId] ?? worstHazardId,
        score: minHazard,
        pointsLost,
      };
    }
  }

  const regretFlags: { id: LayerId; warning: string; score: number }[] = [];
  for (const item of REGRET_WATCH) {
    const raster = rasterById.get(item.id);
    if (!raster) continue;
    const s = sampleEffectiveScore(item.id, raster, result.field, k, lon, lat, true);
    if (s !== null && s < item.threshold) {
      regretFlags.push({
        id: item.id,
        warning: item.warning,
        score: s,
      });
    }
  }
  regretFlags.sort((a, b) => a.score - b.score || a.id.localeCompare(b.id));

  return {
    lon,
    lat,
    score: mean[k],
    spread: spread[k],
    known: known[k],
    water: false,
    pillars,
    topStrengths: strengthCandidates.slice(0, 5),
    topWeaknesses: weaknessCandidates.slice(0, 4),
    hazardPenalty,
    regretFlags,
  };
}
