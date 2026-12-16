import { describe, expect, it } from "vitest";
import { LAYERS, bonusSpecFor, radiusKmFor } from "./layers";
import {
  TRANSITCONN_DECAY_KM,
  TRANSITCONN_LAYERS,
  TRANSITCONN_RASTER_FILE,
  isTransitconnLayerId,
  transitconnBonusSpec,
} from "./layers_transitconn";
import { overlayColorFor, overlayLegendFor } from "./overlays";

describe("transitconn layer (#transitconn GTFS frequency x reach)", () => {
  it("registers transitconn in LAYERS with exact raster contract", () => {
    expect(LAYERS).toHaveLength(180);
    const def = LAYERS.find((l) => l.id === "transitconn");
    expect(def).toBeDefined();
    expect(isTransitconnLayerId("transitconn")).toBe(true);
    expect(isTransitconnLayerId("parks")).toBe(false);
    expect(TRANSITCONN_LAYERS).toHaveLength(1);
    expect(TRANSITCONN_RASTER_FILE.transitconn).toBe("transitconn-walk-raster.json");
    expect(bonusSpecFor("transitconn")).toEqual(transitconnBonusSpec("transitconn"));
    expect(radiusKmFor("transitconn")).toBe(TRANSITCONN_DECAY_KM.transitconn);
  });

  it("exposes valid Estonian legend and overlay color", () => {
    expect(overlayColorFor("transitconn")).toMatch(/^#[0-9a-f]{6}$/i);
    expect(overlayLegendFor("transitconn").length).toBeGreaterThan(10);
  });
});
