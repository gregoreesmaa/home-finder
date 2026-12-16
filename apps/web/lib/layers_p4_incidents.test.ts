import { describe, expect, it } from "vitest";
import {
  INCIDENTS_BONUS,
  INCIDENTS_CACHE_FILE,
  INCIDENTS_DECAY,
  INCIDENTS_DEFS,
  INCIDENTS_HOOK,
  INCIDENTS_LAYER_IDS,
  INCIDENTS_NO_METRO,
  INCIDENTS_POLE_DATASET,
  INCIDENTS_RASTER_FILE,
  INCIDENTS_TAGS,
  INCIDENTS_TTL_S,
  bonusSpecForIncidents,
  incidentPointsForCache,
  incidentPointsForPoleTable,
  isIncidentsLayerId,
} from "./layers_p4_incidents";

describe("incidents registry (#763)", () => {
  it("defines exactly the incidents overlay", () => {
    expect(INCIDENTS_LAYER_IDS).toEqual(["incidents"]);
    expect(INCIDENTS_DEFS.map((d) => d.id)).toEqual(INCIDENTS_LAYER_IDS);
    expect(INCIDENTS_HOOK).toMatch(/INCIDENTS-HOOK \(#763\)/);
    expect(INCIDENTS_TTL_S).toBe(6 * 3600);
    expect(INCIDENTS_CACHE_FILE).toBe("tomtom_incidents.json");
  });

  it("binds the P4 slice label and markers-only spec", () => {
    expect(INCIDENTS_DEFS[0].paramIds).toEqual([]);
    expect(INCIDENTS_DEFS[0].paramLabel).toBe("P4-intsidendid");
    expect(INCIDENTS_BONUS.incidents).toEqual({ kind: "pins" });
    expect(bonusSpecForIncidents("incidents")).toEqual({ kind: "pins" });
    expect(bonusSpecForIncidents("transit")).toBeUndefined();
    expect(isIncidentsLayerId("incidents")).toBe(true);
    expect(isIncidentsLayerId("busmesh")).toBe(false);
    expect(INCIDENTS_DECAY.incidents).toBe(0.2);
    expect(INCIDENTS_TAGS.incidents).toContain("highway");
    expect(INCIDENTS_RASTER_FILE.incidents).toBe("incidents-walk-raster.json");
    expect(INCIDENTS_NO_METRO).toBe(true);
  });
});

describe("incidents points (#763)", () => {
  const body = {
    incidents: [
      {
        id: "1",
        properties: { magnitudeOfDelay: 3, freeText: "Ummik" },
        geometry: { coordinates: [[24.75, 59.44], [24.76, 59.45]] },
      },
      {
        id: "2",
        properties: { magnitudeOfDelay: 9 },
        geometry: { coordinates: [[24.7, 59.4]] },
      },
      {
        id: "3",
        properties: {},
        geometry: { coordinates: [] },
      },
      { id: "4", properties: {}, geometry: { coordinates: [["x", true]] } },
      "junk",
    ],
  };

  it("plots first coordinates with magnitudes (unknown stays null)", () => {
    expect(incidentPointsForCache(body)).toEqual([
      { lon: 24.75, lat: 59.44, magnitude: 3 },
      { lon: 24.7, lat: 59.4, magnitude: null },
    ]);
  });

  it("junk bodies read empty", () => {
    expect(incidentPointsForCache(null)).toEqual([]);
    expect(incidentPointsForCache({ incidents: "nope" })).toEqual([]);
  });

  it("does not coerce null, empty string, or false magnitude to 0", () => {
    const rawBody = {
      incidents: [
        { properties: { magnitudeOfDelay: null }, geometry: { coordinates: [[24.71, 59.41]] } },
        { properties: { magnitudeOfDelay: "" }, geometry: { coordinates: [[24.72, 59.42]] } },
        { properties: { magnitudeOfDelay: false }, geometry: { coordinates: [[24.73, 59.43]] } },
        { properties: { magnitudeOfDelay: 0 }, geometry: { coordinates: [[24.74, 59.44]] } },
      ],
    };
    expect(incidentPointsForCache(rawBody)).toEqual([
      { lon: 24.71, lat: 59.41, magnitude: null },
      { lon: 24.72, lat: 59.42, magnitude: null },
      { lon: 24.73, lat: 59.43, magnitude: null },
      { lon: 24.74, lat: 59.44, magnitude: 0 },
    ]);
  });
});

describe("incidents pole table (#782)", () => {
  // dims_tomtom_incidents.build_table rows: lat-first points pairs,
  // unlike the lon-first GeoJSON raw cache shape.
  const body = {
    incidents: [
      {
        incident_id: "i1",
        magnitude: 3,
        points: [
          [59.428, 24.78],
          [59.429, 24.79],
        ],
      },
      { incident_id: "i2", magnitude: 9, points: [[59.41, 24.7]] },
      { incident_id: "i3", magnitude: 1, points: [] },
      {
        incident_id: "i4",
        magnitude: 2,
        points: [["x", true]],
      },
      "junk",
    ],
    fetched_at: 1758326400,
    counts: { total: 4, by_magnitude: { "3": 1 } },
  };

  it("pins the pole dataset name + 6h TTL", () => {
    expect(INCIDENTS_POLE_DATASET).toBe("incidents");
    expect(INCIDENTS_TTL_S).toBe(6 * 3600);
  });

  it("plots first lat-first pairs with magnitudes (unknown stays null)", () => {
    expect(incidentPointsForPoleTable(body)).toEqual([
      { lon: 24.78, lat: 59.428, magnitude: 3 },
      { lon: 24.7, lat: 59.41, magnitude: null },
    ]);
  });

  it("junk bodies read empty", () => {
    expect(incidentPointsForPoleTable(null)).toEqual([]);
    expect(incidentPointsForPoleTable({ incidents: "nope" })).toEqual([]);
    expect(incidentPointsForPoleTable({})).toEqual([]);
  });

  it("does not coerce null, empty string, or false magnitude to 0", () => {
    const rawBody = {
      incidents: [
        { incident_id: "n1", magnitude: null, points: [[59.41, 24.71]] },
        { incident_id: "n2", magnitude: "", points: [[59.42, 24.72]] },
        { incident_id: "n3", magnitude: false, points: [[59.43, 24.73]] },
        { incident_id: "n4", magnitude: 0, points: [[59.44, 24.74]] },
      ],
    };
    expect(incidentPointsForPoleTable(rawBody)).toEqual([
      { lon: 24.71, lat: 59.41, magnitude: null },
      { lon: 24.72, lat: 59.42, magnitude: null },
      { lon: 24.73, lat: 59.43, magnitude: null },
      { lon: 24.74, lat: 59.44, magnitude: 0 },
    ]);
  });
});
