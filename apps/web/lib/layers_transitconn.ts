// Transit connectivity & travel-speed layer (GTFS stop-graph master):
// combines Tallinn GTFS weekday departure frequency + mode diversity
// (bus, trolleybus, tram, train) with scheduled travel time to key
// Tallinn destinations (Vanalinn/Viru, Balti jaam, Ülemiste/Lennujaam,
// Kristiine/Tondi, Kadriorg, TalTech) via sqrt(sagedus × ligipääs) so
// edge-of-city hubs with long travel times do not score as high as
// central and mid-ring hubs.
//
// Self-contained on purpose (GENV precedent): mirrors the LayerDef /
// BonusSpec shapes without importing ./layers at runtime, so there is
// no cycle.
//
// Raster contract (matches scripts/build/batch_transitconn.py):
//   - Master file: osm/transitconn-walk-raster.json (county-only,
//     TRANSITCONN_NO_METRO = true; Euclidean/GTFS stop-graph master)
//   - Derived points: osm/derived-transitconn.json
//   - Calibration: half = 40, sigma = 0.4 km ({ kind: "area", half: 40 })

export type TransitconnLayerId = "transitconn";

export const TRANSITCONN_LAYER_IDS: readonly TransitconnLayerId[] = ["transitconn"];

export function isTransitconnLayerId(id: string): id is TransitconnLayerId {
  return id === "transitconn";
}

export interface TransitconnPoint {
  lat: number;
  lon: number;
  /** Kernel weight (connectivity index); absent means unit weight. */
  a?: number;
  tags?: Record<string, string>;
}

export interface TransitconnLayerDef {
  id: TransitconnLayerId;
  paramIds: number[];
  title: string;
  goodLabel: string;
  badLabel: string;
  source: string;
  fallbackPoints: TransitconnPoint[];
}

export const TRANSITCONN_LAYERS: TransitconnLayerDef[] = [
  {
    id: "transitconn",
    paramIds: [15],
    title: "Ühistranspordi ühenduvus ja kiirus",
    goodLabel: "tihe mitmeliigiline ühendus ja kiire ligipääs keskustesse",
    badLabel: "harv buss või pikk sõiduaeg sihtkohtadesse",
    source:
      "Tallinna GTFS tööpäeva väljumissagedus + liigirikkus (buss, troll, tramm, rong) ja graafikujärgne sõiduaeg Tallinna võtmesihtkohtadesse (Vanalinn/Viru, Balti jaam, Ülemiste/Lennujaam, Kristiine/Tondi, Kadriorg, TalTech) valemiga sqrt(sagedus × ligipääs), et pikkade sõiduaegadega äärelinna sõlmed ei skooriks võrdselt kesk- ja vahevööndi sõlmedega",
    fallbackPoints: [
      { lat: 59.4369, lon: 24.7567, a: 100 }, // Viru / Hobujaama (keskuse mitmeliigiline sõlm)
      { lat: 59.4405, lon: 24.7369, a: 95 }, // Balti jaam (rong + tramm + buss)
      { lat: 59.4133, lon: 24.7289, a: 80 }, // Tondi (tramm + rong + buss vahevööndis)
    ],
  },
];

/**
 * Overpass QL fragment documenting the stop source family (offline
 * snapshot/GTFS builder consumes GTFS directly — no live fetch).
 */
export const TRANSITCONN_TAGS: Record<TransitconnLayerId, string> = {
  transitconn: 'n["public_transport"~"platform|stop_position"];n["highway"="bus_stop"];n["railway"~"tram_stop|station|halt"];',
};

/** Raster master filename next to the base masters (osm/transitconn-walk-raster.json). */
export const TRANSITCONN_RASTER_FILE: Record<TransitconnLayerId, string> = {
  transitconn: "transitconn-walk-raster.json",
};

/**
 * County-only master (no metro master): GTFS stop-graph connectivity
 * decays smoothly at sigma = 0.4 km; 9.375 m cells would be fake precision.
 */
export const TRANSITCONN_NO_METRO = true;

/** Decay radius in km (matches raster sigma = 0.4). */
export const TRANSITCONN_DECAY_KM: Record<TransitconnLayerId, number> = {
  transitconn: 0.4,
};

/** Locked calibration matching osm/transitconn-walk-raster.json. */
export const TRANSITCONN_CAL = {
  transitconn: { half: 40, sigma: 0.4 },
} as const;

export type TransitconnBonusSpec = { kind: "area"; half: number };

export function transitconnBonusSpec(layer: TransitconnLayerId): TransitconnBonusSpec {
  return { kind: "area", half: TRANSITCONN_CAL[layer].half };
}
