"use client";

import {
  memo,
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from "react";
import Link from "next/link";
import "maplibre-gl/dist/maplibre-gl.css";
import { ValueHeatLayer } from "../components/ValueHeatLayer";
import {
  LAYERS,
  bonusSpecFor,
  cleanRaster,
  fetchLayerPoints,
  type BBoxLike,
  type LayerId,
  type LayerPoint,
  type LayerProvenance,
} from "../lib/layers";
import {
  STANDARD_UNKNOWN,
  standardFromWalkRaster,
  type StandardRaster,
} from "../lib/standardRaster";
import {
  buildStandardRasters,
  rasterizePolygonAreas,
  type BuiltRaster,
} from "../lib/aggregateBuild";
import {
  aggregateGridFor,
  aggregateToRgba,
  viewportScaleFor,
  type AggregateField,
  type ViewportScale,
} from "../lib/aggregateRaster";
import { waterMaskFor } from "../lib/waterMask";
import {
  DEFAULT_PILLAR_WEIGHTS,
  DISCOVERY_LAYER_IDS,
  DISCOVERY_PILLAR_DEFS,
  DISCOVERY_PILLARS,
  DISCOVERY_PRESETS,
  combineDiscoveryPillars,
  inspectDiscoveryCell,
  type DiscoveryCellInspection,
  type DiscoveryPillarId,
  type DiscoveryResult,
} from "../lib/discoveryPillars";
import { FOREST_CLASS_SCORE } from "../lib/layers_p4_forest";
import { SHED_BUDGET_SCORE } from "../lib/layers_p4_tomtom_sheds";

const TALLINN_CENTER: [number, number] = [24.7536, 59.437];
const TALLINN_ZOOM = 11.4;
// Covers 100% of Tallinn (Kakumäe, Nõmme, Lasnamäe, Pirita, Viimsi, Paljassaare)
// in one fetch; zooming in auto-sharpens renderBbox without refetch or color shift.
const TALLINN_DATA_BBOX: BBoxLike = {
  minlon: 24.52,
  minlat: 59.33,
  maxlon: 24.98,
  maxlat: 59.54,
};
const OVERVIEW_MAX_COLS = 360;
const ZOOMED_MAX_COLS = 280;
const BBOX_EQ_EPS = 1e-6;

function bboxEquals(a: BBoxLike, b: BBoxLike): boolean {
  if (a === b) return true;
  return (
    Math.abs(a.minlon - b.minlon) <= BBOX_EQ_EPS &&
    Math.abs(a.minlat - b.minlat) <= BBOX_EQ_EPS &&
    Math.abs(a.maxlon - b.maxlon) <= BBOX_EQ_EPS &&
    Math.abs(a.maxlat - b.maxlat) <= BBOX_EQ_EPS
  );
}

function isOutsideBbox(view: BBoxLike, container: BBoxLike): boolean {
  return (
    view.minlon < container.minlon ||
    view.maxlon > container.maxlon ||
    view.minlat < container.minlat ||
    view.maxlat > container.maxlat
  );
}

function clampPaddedBbox(
  view: BBoxLike,
  bounds: BBoxLike,
  padFraction = 0.1,
): BBoxLike {
  const padLon = Math.max(0, view.maxlon - view.minlon) * padFraction;
  const padLat = Math.max(0, view.maxlat - view.minlat) * padFraction;
  const minlon = Math.max(bounds.minlon, view.minlon - padLon);
  const maxlon = Math.min(bounds.maxlon, view.maxlon + padLon);
  const minlat = Math.max(bounds.minlat, view.minlat - padLat);
  const maxlat = Math.min(bounds.maxlat, view.maxlat + padLat);
  if (!(maxlon > minlon) || !(maxlat > minlat)) {
    return bounds;
  }
  return { minlon, minlat, maxlon, maxlat };
}

function shouldRefetchBbox(fetched: BBoxLike, nextView: BBoxLike): boolean {
  const cx = (nextView.minlon + nextView.maxlon) / 2;
  const cy = (nextView.minlat + nextView.maxlat) / 2;
  if (
    cx < fetched.minlon ||
    cx > fetched.maxlon ||
    cy < fetched.minlat ||
    cy > fetched.maxlat
  ) {
    return true;
  }
  const fetchedArea =
    Math.max(0, fetched.maxlon - fetched.minlon) *
    Math.max(0, fetched.maxlat - fetched.minlat);
  const viewArea =
    Math.max(0, nextView.maxlon - nextView.minlon) *
    Math.max(0, nextView.maxlat - nextView.minlat);
  return fetchedArea > 0 && viewArea > fetchedArea * 4.5;
}

function viewportScaleForSubBbox(
  field: AggregateField,
  sub: BBoxLike,
  water?: Uint8Array | null,
): ViewportScale | null {
  const { cols, rows, bbox, mean, spread } = field;
  if (cols <= 0 || rows <= 0) return null;
  const spanLon = bbox.maxlon - bbox.minlon;
  const spanLat = bbox.maxlat - bbox.minlat;
  if (!(spanLon > 0) || !(spanLat > 0)) return viewportScaleFor(field, water);

  const x0 = Math.max(
    0,
    Math.floor(((sub.minlon - bbox.minlon) / spanLon) * (cols - 1)),
  );
  const x1 = Math.min(
    cols - 1,
    Math.ceil(((sub.maxlon - bbox.minlon) / spanLon) * (cols - 1)),
  );
  const y0 = Math.max(
    0,
    Math.floor(((sub.minlat - bbox.minlat) / spanLat) * (rows - 1)),
  );
  const y1 = Math.min(
    rows - 1,
    Math.ceil(((sub.maxlat - bbox.minlat) / spanLat) * (rows - 1)),
  );
  if (x0 > x1 || y0 > y1) return viewportScaleFor(field, water);

  const subMeans: number[] = [];
  const subSpreads: number[] = [];
  for (let iy = y0; iy <= y1; iy++) {
    const rowOff = iy * cols;
    for (let ix = x0; ix <= x1; ix++) {
      const k = rowOff + ix;
      if (water && water[k] === 1) continue;
      const m = mean[k];
      if (!Number.isFinite(m)) continue;
      subMeans.push(m);
      subSpreads.push(spread[k]);
    }
  }
  if (subMeans.length === 0) return viewportScaleFor(field, water);
  return viewportScaleFor({
    mean: Float64Array.from(subMeans),
    spread: Float64Array.from(subSpreads),
  });
}

const MAX_FETCH_CONCURRENCY = 12;
const PROGRESSIVE_FLUSH_BATCH = 8;
const PROGRESSIVE_FLUSH_MS = 300;
const FEED_CACHE_MAX = 200;
const STORE_KEY = "hf-discovery-v1";
const MAX_PINNED = 3;

const FOCUS_CHIPS: readonly {
  label: string;
  center: [number, number];
  zoom: number;
}[] = [
  { label: "Tallinn", center: [24.7536, 59.437], zoom: 11.4 },
  { label: "Kesklinn", center: [24.7536, 59.437], zoom: 13.2 },
  { label: "Kristiine / Tondi", center: [24.725, 59.413], zoom: 13.5 },
  { label: "Põhja-Tallinn", center: [24.718, 59.45], zoom: 13.0 },
  { label: "Nõmme", center: [24.682, 59.386], zoom: 12.8 },
  { label: "Pirita", center: [24.835, 59.468], zoom: 12.8 },
  { label: "Kogu Eesti", center: [25.0, 58.75], zoom: 7.0 },
];

interface LayerFeed {
  id: LayerId;
  title: string;
  points?: LayerPoint[];
  raster?: StandardRaster;
}

const FEED_CACHE = new Map<string, LayerFeed>();

function feedBboxKey(bbox: BBoxLike): string {
  return `${bbox.minlon.toFixed(4)},${bbox.minlat.toFixed(4)},${bbox.maxlon.toFixed(4)},${bbox.maxlat.toFixed(4)}`;
}

function getCachedFeed(key: string): LayerFeed | undefined {
  const hit = FEED_CACHE.get(key);
  if (hit !== undefined) {
    // Refresh insertion order for LRU eviction.
    FEED_CACHE.delete(key);
    FEED_CACHE.set(key, hit);
  }
  return hit;
}

function setCachedFeed(key: string, feed: LayerFeed): void {
  if (FEED_CACHE.has(key)) {
    FEED_CACHE.delete(key);
  } else if (FEED_CACHE.size >= FEED_CACHE_MAX) {
    const oldestKey = FEED_CACHE.keys().next().value;
    if (oldestKey !== undefined) {
      FEED_CACHE.delete(oldestKey);
    }
  }
  FEED_CACHE.set(key, feed);
}

interface PinnedSpot {
  id: string;
  label: string;
  lon: number;
  lat: number;
  snapshot: DiscoveryCellInspection;
}

interface StoredDiscovery {
  weights: Record<DiscoveryPillarId, number>;
  pearlSynergy: number;
  hazardFloor: boolean;
  lockedScale: boolean;
  activePreset: string | null;
  prevWeights: Partial<Record<DiscoveryPillarId, number>>;
}

function initialCamera(): {
  center: [number, number];
  zoom: number;
  fromUrl: boolean;
} {
  if (typeof window === "undefined") {
    return { center: TALLINN_CENTER, zoom: TALLINN_ZOOM, fromUrl: false };
  }
  const parts = new URLSearchParams(window.location.search)
    .get("c")
    ?.split(",")
    .map(Number);
  if (!parts || parts.length !== 3 || !parts.every(Number.isFinite)) {
    return { center: TALLINN_CENTER, zoom: TALLINN_ZOOM, fromUrl: false };
  }
  const [lon, lat, zoom] = parts;
  if (
    lon < -180 ||
    lon > 180 ||
    lat < -90 ||
    lat > 90 ||
    zoom < 0 ||
    zoom > 22
  ) {
    return { center: TALLINN_CENTER, zoom: TALLINN_ZOOM, fromUrl: false };
  }
  return { center: [lon, lat], zoom, fromUrl: true };
}

const POLYGON_AREA_LAYER_IDS = new Set<LayerId>([
  "noise",
  "seveso",
  "floodzone",
  "forest",
  "shed-15-peak",
]);

// `parks` uses the server-side private-garden-filtered points endpoint rather
// than the stale pre-fix offline walk raster.
const POINTS_FIRST_LAYERS = new Set<LayerId>(["parks"]);

function noiseBandScore(leg: unknown, bandDb: number): number {
  const eff = leg === "Lnight" ? bandDb + 5 : bandDb;
  if (eff >= 70) return 5;
  if (eff >= 65) return 20;
  if (eff >= 60) return 40;
  if (eff >= 55) return 60;
  if (eff >= 50) return 75;
  return 85;
}

function toLonLatRing(
  raw: unknown,
  flipLatLon: boolean,
): [number, number][] | null {
  if (!Array.isArray(raw) || raw.length < 3) return null;
  const ring: [number, number][] = [];
  for (const pt of raw) {
    if (!Array.isArray(pt) || pt.length < 2) continue;
    const a = Number(pt[0]);
    const b = Number(pt[1]);
    if (!Number.isFinite(a) || !Number.isFinite(b)) continue;
    ring.push(flipLatLon ? [b, a] : [a, b]);
  }
  return ring.length >= 3 ? ring : null;
}

async function fetchPolygonAreaFeed(
  id: LayerId,
  title: string,
  grid: { cols: number; rows: number; bbox: BBoxLike },
  fresh: () => boolean,
): Promise<LayerFeed | null> {
  const url =
    id === "shed-15-peak"
      ? `/api/layers/sheds/areas?layer=${encodeURIComponent(id)}`
      : `/api/layers/${encodeURIComponent(id)}/areas`;

  try {
    const res = await fetch(url);
    if (!fresh() || !res.ok) return null;
    const body: unknown = await res.json();
    if (!fresh()) return null;
    if (
      !body ||
      typeof body !== "object" ||
      !Array.isArray((body as { areas?: unknown }).areas)
    ) {
      return null;
    }
    const rawAreas = (body as { areas: unknown[] }).areas;
    if (rawAreas.length === 0) return null;

    const polyAreas: Array<{ ring: [number, number][]; score: number }> = [];

    if (id === "shed-15-peak") {
      const insideScore = SHED_BUDGET_SCORE[900];
      for (const item of rawAreas) {
        if (!item || typeof item !== "object") continue;
        const ring = toLonLatRing((item as { ring?: unknown }).ring, true);
        if (ring) polyAreas.push({ ring, score: insideScore });
      }
      if (polyAreas.length === 0) return null;
      return {
        id,
        title,
        raster: rasterizePolygonAreas(polyAreas, grid, 20, "max"),
      };
    }

    const pushMultiRings = (rawRings: unknown, score: number) => {
      if (!Array.isArray(rawRings)) return;
      for (const r of rawRings) {
        const ring = toLonLatRing(r, false);
        if (ring) polyAreas.push({ ring, score });
      }
    };

    if (id === "noise") {
      for (const item of rawAreas) {
        if (!item || typeof item !== "object") continue;
        const o = item as { leg?: unknown; band_db?: unknown; r?: unknown };
        if (typeof o.band_db !== "number" || !Number.isFinite(o.band_db)) {
          continue;
        }
        pushMultiRings(o.r, noiseBandScore(o.leg, o.band_db));
      }
      if (polyAreas.length === 0) return null;
      return {
        id,
        title,
        raster: rasterizePolygonAreas(polyAreas, grid, 90, "min"),
      };
    }

    if (id === "forest") {
      for (const item of rawAreas) {
        if (!item || typeof item !== "object") continue;
        const o = item as { cls?: unknown; r?: unknown };
        const score =
          typeof o.cls === "number" && o.cls in FOREST_CLASS_SCORE
            ? FOREST_CLASS_SCORE[o.cls]
            : 30;
        pushMultiRings(o.r, score);
      }
      if (polyAreas.length === 0) return null;
      return {
        id,
        title,
        raster: rasterizePolygonAreas(
          polyAreas,
          grid,
          STANDARD_UNKNOWN,
          "min",
        ),
      };
    }

    const spec: {
      inside: number;
      outside: number;
      combine: "min" | "max";
    } =
      id === "seveso"
        ? { inside: 10, outside: 100, combine: "min" }
        : id === "floodzone"
          ? { inside: 15, outside: 100, combine: "min" }
          : { inside: 90, outside: 25, combine: "max" };

    for (const item of rawAreas) {
      if (!item || typeof item !== "object") continue;
      pushMultiRings((item as { r?: unknown }).r, spec.inside);
    }
    if (polyAreas.length === 0) return null;
    return {
      id,
      title,
      raster: rasterizePolygonAreas(
        polyAreas,
        grid,
        spec.outside,
        spec.combine,
      ),
    };
  } catch {
    return null;
  }
}

function isUsableProvenance(p: LayerProvenance): boolean {
  return (
    p === "live" ||
    p === "cache" ||
    p === "stale" ||
    p === "snapshot" ||
    p === "empty"
  );
}

function loadStored(): StoredDiscovery | null {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    const json: unknown = JSON.parse(raw);
    if (!json || typeof json !== "object") return null;
    const body = json as Record<string, unknown>;

    const weights: Record<DiscoveryPillarId, number> = {
      ...DEFAULT_PILLAR_WEIGHTS,
    };
    if (body.weights && typeof body.weights === "object") {
      const wMap = body.weights as Record<string, unknown>;
      for (const id of DISCOVERY_PILLARS) {
        const v = wMap[id];
        if (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 2) {
          weights[id] = v;
        }
      }
    }

    const pearlSynergy =
      typeof body.pearlSynergy === "number" &&
      Number.isFinite(body.pearlSynergy) &&
      body.pearlSynergy >= 0 &&
      body.pearlSynergy <= 1
        ? body.pearlSynergy
        : 0.5;

    const hazardFloor =
      typeof body.hazardFloor === "boolean" ? body.hazardFloor : true;

    const lockedScale =
      typeof body.lockedScale === "boolean" ? body.lockedScale : true;

    const activePreset =
      typeof body.activePreset === "string" || body.activePreset === null
        ? body.activePreset
        : "balanced";

    const prevWeights: Partial<Record<DiscoveryPillarId, number>> = {};
    if (body.prevWeights && typeof body.prevWeights === "object") {
      const pMap = body.prevWeights as Record<string, unknown>;
      for (const id of DISCOVERY_PILLARS) {
        const v = pMap[id];
        if (typeof v === "number" && Number.isFinite(v) && v > 0 && v <= 2) {
          prevWeights[id] = v;
        }
      }
    }

    return {
      weights,
      pearlSynergy,
      hazardFloor,
      lockedScale,
      activePreset,
      prevWeights,
    };
  } catch {
    return null;
  }
}

function scoreTone(score: number): { bg: string; fg: string; bar: string } {
  if (score >= 65) {
    return { bg: "#dcfce7", fg: "#15803d", bar: "#16a34a" };
  }
  if (score >= 40) {
    return { bg: "#fef3c7", fg: "#b45309", bar: "#d97706" };
  }
  return { bg: "#fee2e2", fg: "#b91c1c", bar: "#dc2626" };
}

function formatDelta(delta: number | null): { text: string; color: string } {
  if (delta === null || !Number.isFinite(delta)) {
    return { text: "—", color: "#94a3b8" };
  }
  const r = Math.round(delta);
  if (r > 0) return { text: `+${r}`, color: "#15803d" };
  if (r < 0) return { text: `\u2212${Math.abs(r)}`, color: "#b91c1c" };
  return { text: "0", color: "#64748b" };
}

function formatWeight(w: number): string {
  return `×${Number(w.toFixed(2))}`;
}

interface PresetBarProps {
  activePreset: string | null;
  onApplyPreset: (presetId: string) => void;
}

const PresetBar = memo(function PresetBar({
  activePreset,
  onApplyPreset,
}: PresetBarProps) {
  return (
    <section aria-label="Profiilid">
      <div
        style={{
          fontSize: "0.72rem",
          fontWeight: 700,
          textTransform: "uppercase",
          letterSpacing: "0.04em",
          color: "#64748b",
          marginBottom: 6,
        }}
      >
        Profiilid
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
        {DISCOVERY_PRESETS.map((preset) => {
          const isActive = activePreset === preset.id;
          return (
            <button
              key={preset.id}
              type="button"
              title={preset.description}
              aria-pressed={isActive}
              onClick={() => onApplyPreset(preset.id)}
              style={{
                padding: "5px 9px",
                fontSize: "0.77rem",
                lineHeight: 1.25,
                borderRadius: 8,
                border: isActive
                  ? "1.5px solid #15803d"
                  : "1px solid #cbd5e1",
                background: isActive ? "#15803d" : "#ffffff",
                color: isActive ? "#ffffff" : "#1e293b",
                fontWeight: isActive ? 600 : 500,
                cursor: "pointer",
                textAlign: "left",
              }}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
    </section>
  );
});

interface PillarSliderRowProps {
  id: DiscoveryPillarId;
  label: string;
  description: string;
  defaultWeight: number;
  weight: number;
  onToggle: (id: DiscoveryPillarId, fallback: number) => void;
  onWeightChange: (id: DiscoveryPillarId, value: number) => void;
}

const PillarSliderRow = memo(function PillarSliderRow({
  id,
  label,
  description,
  defaultWeight,
  weight,
  onToggle,
  onWeightChange,
}: PillarSliderRowProps) {
  const checked = weight > 0;
  const handleToggle = useCallback(() => {
    onToggle(id, defaultWeight);
  }, [onToggle, id, defaultWeight]);
  const handleRangeChange = useCallback(
    (e: ChangeEvent<HTMLInputElement>) => {
      onWeightChange(id, Number(e.target.value));
    },
    [onWeightChange, id],
  );

  return (
    <div
      style={{
        padding: "8px 10px",
        borderRadius: 8,
        border: "1px solid #e2e8f0",
        background: checked ? "#ffffff" : "#f8fafc",
        opacity: checked ? 1 : 0.72,
      }}
    >
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          gap: 6,
        }}
      >
        <label
          style={{
            display: "flex",
            alignItems: "center",
            gap: 6,
            fontSize: "0.82rem",
            fontWeight: 600,
            color: "#0f172a",
            cursor: "pointer",
          }}
        >
          <input
            type="checkbox"
            checked={checked}
            aria-label={`${label} sees/väljas`}
            onChange={handleToggle}
          />
          <span>{label}</span>
        </label>
        <span
          style={{
            fontSize: "0.75rem",
            fontWeight: 600,
            fontVariantNumeric: "tabular-nums",
            padding: "1px 6px",
            borderRadius: 999,
            background: checked ? "#f1f5f9" : "#e2e8f0",
            color: checked ? "#0f172a" : "#64748b",
            flexShrink: 0,
          }}
        >
          {formatWeight(weight)}
        </span>
      </div>
      <p
        style={{
          fontSize: "0.72rem",
          lineHeight: 1.32,
          color: "#64748b",
          margin: "3px 0 6px 20px",
        }}
      >
        {description}
      </p>
      <div style={{ paddingLeft: 20 }}>
        <input
          type="range"
          min={0}
          max={2}
          step={0.25}
          value={weight}
          aria-label={`${label} kaal`}
          onChange={handleRangeChange}
          style={{ width: "100%", accentColor: "#15803d" }}
        />
      </div>
    </div>
  );
});

interface InspectorCardProps {
  inspection: DiscoveryCellInspection;
  hasPinned: boolean;
  isPinned: boolean;
  pinnedCount: number;
  onClose: () => void;
  onPin: () => void;
}

const InspectorCard = memo(function InspectorCard({
  inspection,
  hasPinned,
  isPinned,
  pinnedCount,
  onClose,
  onPin,
}: InspectorCardProps) {
  const tone = scoreTone(inspection.score);
  const pinDisabled = isPinned || pinnedCount >= MAX_PINNED;

  return (
    <section
      aria-label="Miks see koht?"
      style={{
        position: "absolute",
        top: 12,
        right: 12,
        width: 336,
        maxWidth: "calc(100vw - 24px)",
        maxHeight: hasPinned ? "calc(100vh - 220px)" : "calc(100vh - 24px)",
        overflowY: "auto",
        zIndex: 20,
        background: "rgba(255, 255, 255, 0.97)",
        border: "1px solid #e2e8f0",
        borderRadius: 12,
        padding: "12px 14px",
        boxShadow: "0 8px 28px rgba(15, 23, 42, 0.16)",
        backdropFilter: "blur(8px)",
        display: "flex",
        flexDirection: "column",
        gap: 10,
      }}
    >
      {/* Card header */}
      <div
        style={{
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          gap: 8,
        }}
      >
        <strong style={{ fontSize: "0.92rem", color: "#0f172a" }}>
          Miks see koht?
        </strong>
        <button
          type="button"
          aria-label="Sulge inspektor"
          onClick={onClose}
          style={{
            padding: "2px 8px",
            fontSize: "0.9rem",
            borderRadius: 6,
            border: "1px solid #e2e8f0",
            background: "#f8fafc",
            color: "#475569",
          }}
        >
          ×
        </button>
      </div>

      {/* Score badge + coordinates + known layers */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 10,
          padding: "8px 10px",
          borderRadius: 10,
          background: "#f8fafc",
          border: "1px solid #e2e8f0",
        }}
      >
        <div
          style={{
            minWidth: 52,
            textAlign: "center",
            padding: "6px 8px",
            borderRadius: 8,
            background: tone.bg,
            color: tone.fg,
            fontWeight: 800,
            fontSize: "1.25rem",
            lineHeight: 1,
            fontVariantNumeric: "tabular-nums",
          }}
        >
          {Math.round(inspection.score)}
        </div>
        <div style={{ fontSize: "0.75rem", color: "#475569" }}>
          <div style={{ fontWeight: 600, color: "#0f172a" }}>
            {inspection.lat.toFixed(4)}, {inspection.lon.toFixed(4)}
          </div>
          <div>{inspection.known} aktiivset kihti · skaala 0–100</div>
        </div>
      </div>

      {/* Objective Hazard Floor callout banner */}
      {inspection.hazardPenalty && (
        <div
          role="status"
          style={{
            fontSize: "0.75rem",
            lineHeight: 1.35,
            padding: "7px 9px",
            borderRadius: 8,
            background: "#fef2f2",
            border: "1px solid #fecaca",
            color: "#991b1b",
            fontWeight: 600,
          }}
        >
          Objektiivne ohupiir: {inspection.hazardPenalty.title} (
          {Math.round(inspection.hazardPenalty.score)}/100) vähendas skoori
          &minus;{inspection.hazardPenalty.pointsLost} p
        </div>
      )}

      {/* 7 pillars with progress bars & delta vs Tallinn median */}
      <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
        <div
          style={{
            display: "flex",
            justifyContent: "space-between",
            fontSize: "0.7rem",
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: "0.04em",
            color: "#64748b",
          }}
        >
          <span>7 sammast</span>
          <span>skoor · vs mediaan</span>
        </div>
        {inspection.pillars.map((p) => {
          const s = p.score !== null ? Math.round(p.score) : null;
          const pTone = s !== null ? scoreTone(s) : null;
          const d = formatDelta(p.delta);
          return (
            <div key={p.id} style={{ fontSize: "0.76rem" }}>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  marginBottom: 2,
                }}
              >
                <span style={{ fontWeight: 500, color: "#1e293b" }}>
                  {p.shortLabel}
                </span>
                <span
                  style={{
                    fontVariantNumeric: "tabular-nums",
                    display: "inline-flex",
                    gap: 6,
                  }}
                >
                  <strong style={{ color: "#0f172a" }}>
                    {s !== null ? s : "—"}
                  </strong>
                  <span
                    style={{
                      color: d.color,
                      fontWeight: 600,
                      minWidth: 28,
                      textAlign: "right",
                    }}
                  >
                    {d.text}
                  </span>
                </span>
              </div>
              <div
                style={{
                  height: 6,
                  borderRadius: 999,
                  background: "#e2e8f0",
                  overflow: "hidden",
                }}
              >
                {s !== null && pTone && (
                  <div
                    style={{
                      width: `${Math.max(2, Math.min(100, s))}%`,
                      height: "100%",
                      borderRadius: 999,
                      background: pTone.bar,
                    }}
                  />
                )}
              </div>
            </div>
          );
        })}
      </div>

      {/* Weaknesses ("Miks madal / puudused") + Strengths ("Tugevused") */}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        <div>
          <div
            style={{
              fontSize: "0.7rem",
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.04em",
              color: "#991b1b",
              marginBottom: 4,
            }}
          >
            Miks madal / puudused
          </div>
          {inspection.topWeaknesses.length > 0 ? (
            <ul
              style={{
                listStyle: "none",
                padding: 0,
                margin: 0,
                display: "flex",
                flexDirection: "column",
                gap: 3,
                fontSize: "0.76rem",
              }}
            >
              {inspection.topWeaknesses.map((wk) => (
                <li
                  key={wk.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 6,
                    color: "#991b1b",
                    background: "#fef2f2",
                    padding: "3px 7px",
                    borderRadius: 6,
                  }}
                >
                  <span>&minus; {wk.title}</span>
                  <span
                    style={{
                      fontVariantNumeric: "tabular-nums",
                      fontSize: "0.71rem",
                      fontWeight: 700,
                      padding: "1px 6px",
                      borderRadius: 999,
                      background: "#fee2e2",
                      color: "#991b1b",
                      flexShrink: 0,
                    }}
                  >
                    {Math.round(wk.score)}/100
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p style={{ fontSize: "0.75rem", color: "#64748b", margin: 0 }}>
              Madalaid kihte (&lt; 55) selles kohas ei leitud.
            </p>
          )}
        </div>

        <div>
          <div
            style={{
              fontSize: "0.7rem",
              fontWeight: 700,
              textTransform: "uppercase",
              letterSpacing: "0.04em",
              color: "#166534",
              marginBottom: 4,
            }}
          >
            Tugevused
          </div>
          {inspection.topStrengths.length > 0 ? (
            <ul
              style={{
                listStyle: "none",
                padding: 0,
                margin: 0,
                display: "flex",
                flexDirection: "column",
                gap: 3,
                fontSize: "0.76rem",
              }}
            >
              {inspection.topStrengths.slice(0, 3).map((st) => (
                <li
                  key={st.id}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 6,
                    color: "#166534",
                    background: "#f0fdf4",
                    padding: "3px 7px",
                    borderRadius: 6,
                  }}
                >
                  <span>+ {st.title}</span>
                  <span
                    style={{
                      fontVariantNumeric: "tabular-nums",
                      fontSize: "0.71rem",
                      fontWeight: 700,
                      padding: "1px 6px",
                      borderRadius: 999,
                      background: "#dcfce7",
                      color: "#166534",
                      flexShrink: 0,
                    }}
                  >
                    {Math.round(st.score)}/100
                  </span>
                </li>
              ))}
            </ul>
          ) : (
            <p style={{ fontSize: "0.75rem", color: "#64748b", margin: 0 }}>
              Üksikuid esiletõusvaid tugevusi ei leitud.
            </p>
          )}
        </div>
      </div>

      {/* Regret / Hazard Warnings */}
      <div>
        <div
          style={{
            fontSize: "0.7rem",
            fontWeight: 700,
            textTransform: "uppercase",
            letterSpacing: "0.04em",
            color: "#64748b",
            marginBottom: 4,
          }}
        >
          Hoiatused
        </div>
        {inspection.regretFlags.length > 0 ? (
          <div style={{ display: "flex", flexWrap: "wrap", gap: 5 }}>
            {inspection.regretFlags.map((flag) => {
              const severe = flag.score < 25;
              return (
                <span
                  key={flag.id}
                  style={{
                    fontSize: "0.72rem",
                    padding: "3px 7px",
                    borderRadius: 6,
                    background: severe ? "#fee2e2" : "#fef3c7",
                    color: severe ? "#991b1b" : "#92400e",
                    border: severe
                      ? "1px solid #fecaca"
                      : "1px solid #fde68a",
                    fontWeight: 500,
                  }}
                >
                  ⚠ {flag.warning} ({Math.round(flag.score)})
                </span>
              );
            })}
          </div>
        ) : (
          <div
            style={{
              fontSize: "0.75rem",
              color: "#166534",
              background: "#f0fdf4",
              border: "1px solid #bbf7d0",
              borderRadius: 6,
              padding: "4px 8px",
            }}
          >
            Suuri ohumärke ei leitud
          </div>
        )}
      </div>

      {/* Pin to Compare button */}
      <button
        type="button"
        onClick={onPin}
        disabled={pinDisabled}
        style={{
          padding: "7px 10px",
          fontSize: "0.8rem",
          fontWeight: 600,
          borderRadius: 8,
          border: "1px solid #15803d",
          background: pinDisabled ? "#f1f5f9" : "#15803d",
          color: pinDisabled ? "#64748b" : "#ffffff",
          cursor: pinDisabled ? "default" : "pointer",
        }}
      >
        {isPinned
          ? "Kinnitatud võrdlusesse"
          : pinnedCount >= MAX_PINNED
            ? `Võrdlus täis (${MAX_PINNED}/${MAX_PINNED})`
            : `Kinnita võrdluseks (${pinnedCount}/${MAX_PINNED})`}
      </button>
    </section>
  );
});

export default function TallinnDiscoveryPage() {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [fetchedBbox, setFetchedBbox] = useState<BBoxLike>(TALLINN_DATA_BBOX);
  const [renderBbox, setRenderBbox] = useState<BBoxLike>(TALLINN_DATA_BBOX);
  const [view, setView] = useState<BBoxLike>(TALLINN_DATA_BBOX);
  const [feeds, setFeeds] = useState<LayerFeed[]>([]);
  const [loadedCount, setLoadedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(DISCOVERY_LAYER_IDS.length);
  const [building, setBuilding] = useState(true);

  const [weights, setWeights] = useState<Record<DiscoveryPillarId, number>>({
    ...DEFAULT_PILLAR_WEIGHTS,
  });
  const [pearlSynergy, setPearlSynergy] = useState(0.5);
  const [hazardFloor, setHazardFloor] = useState(true);
  const [lockedScale, setLockedScale] = useState(true);
  const [activePreset, setActivePreset] = useState<string | null>("balanced");

  const [selectedSpot, setSelectedSpot] = useState<DiscoveryCellInspection | null>(
    null,
  );
  const [pinnedSpots, setPinnedSpots] = useState<PinnedSpot[]>([]);

  const prevWeightsRef = useRef<Partial<Record<DiscoveryPillarId, number>>>({});
  const hydratedRef = useRef(false);
  const requestRef = useRef(0);
  const pinSeqRef = useRef(1);
  const fetchedBboxRef = useRef<BBoxLike>(TALLINN_DATA_BBOX);
  const renderBboxRef = useRef<BBoxLike>(TALLINN_DATA_BBOX);
  const tallinnScaleRef = useRef<ViewportScale | null>(null);

  const mapDiv = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<ValueHeatLayer | null>(null);

  const discoveryRef = useRef<DiscoveryResult | null>(null);
  const scaleRef = useRef<ViewportScale | null>(null);
  const maskRef = useRef<Uint8Array | null>(null);
  const builtRef = useRef<BuiltRaster[]>([]);
  const titlesRef = useRef<Record<string, string>>({});

  // Hydrate persisted state once on client mount.
  useEffect(() => {
    const stored = loadStored();
    if (stored) {
      setWeights(stored.weights);
      setPearlSynergy(stored.pearlSynergy);
      setHazardFloor(stored.hazardFloor);
      setLockedScale(stored.lockedScale);
      setActivePreset(stored.activePreset);
      prevWeightsRef.current = stored.prevWeights;
    }
    return () => {
      hydratedRef.current = false;
    };
  }, []);

  // Persist user preferences after initial hydration.
  useEffect(() => {
    if (!hydratedRef.current) {
      hydratedRef.current = true;
      return;
    }
    try {
      window.localStorage.setItem(
        STORE_KEY,
        JSON.stringify({
          weights,
          pearlSynergy,
          hazardFloor,
          lockedScale,
          activePreset,
          prevWeights: prevWeightsRef.current,
        }),
      );
    } catch {
      // Best-effort persistence (private mode / storage quota).
    }
  }, [weights, pearlSynergy, hazardFloor, lockedScale, activePreset]);

  // Resize MapLibre smoothly when sidebar toggles.
  useEffect(() => {
    const raf = requestAnimationFrame(() => {
      mapRef.current?.resize();
    });
    return () => cancelAnimationFrame(raf);
  }, [sidebarOpen]);

  // Fetch ONLY the curated DISCOVERY_LAYER_IDS with a 12-worker pool,
  // backed by a module-level LRU feed cache and progressive heatmap flushes.
  useEffect(() => {
    let cancelled = false;
    let flushTimer: ReturnType<typeof setTimeout> | null = null;
    const reqId = ++requestRef.current;
    const fresh = () => !cancelled && reqId === requestRef.current;

    const discoverySet = new Set<LayerId>(DISCOVERY_LAYER_IDS);
    const eligible = LAYERS.filter((l) => {
      if (!discoverySet.has(l.id)) return false;
      try {
        return bonusSpecFor(l.id).kind !== "pins";
      } catch {
        return false;
      }
    });

    const fetchGrid = aggregateGridFor(fetchedBbox, OVERVIEW_MAX_COLS);
    const bboxKey = feedBboxKey(fetchedBbox);
    const results: (LayerFeed | null)[] = new Array(eligible.length).fill(null);
    const pendingIndices: number[] = [];
    let cachedCount = 0;

    for (let i = 0; i < eligible.length; i++) {
      const cached = getCachedFeed(`${eligible[i].id}|${bboxKey}`);
      if (cached) {
        results[i] = cached;
        cachedCount += 1;
      } else {
        pendingIndices.push(i);
      }
    }

    const collectOk = (): LayerFeed[] => {
      const ok: LayerFeed[] = [];
      for (const r of results) {
        if (r) ok.push(r);
      }
      return ok;
    };

    setTotalCount(eligible.length);

    // Full cache hit: render instantaneously with 0 network requests.
    if (pendingIndices.length === 0) {
      setLoadedCount(eligible.length);
      setFeeds(collectOk());
      setBuilding(false);
      return () => {
        cancelled = true;
      };
    }

    let done = cachedCount;
    let nextQueuePos = 0;
    let dirtySinceFlush = false;
    let completedSinceFlush = 0;

    setLoadedCount(done);
    if (cachedCount > 0) {
      setFeeds(collectOk());
    }
    setBuilding(true);

    const flushFeeds = () => {
      if (flushTimer) {
        clearTimeout(flushTimer);
        flushTimer = null;
      }
      if (!fresh() || !dirtySinceFlush) return;
      dirtySinceFlush = false;
      completedSinceFlush = 0;
      setFeeds(collectOk());
    };

    const fetchOne = async (
      l: (typeof eligible)[number],
    ): Promise<LayerFeed | null> => {
      if (POLYGON_AREA_LAYER_IDS.has(l.id)) {
        return fetchPolygonAreaFeed(l.id, l.title, fetchGrid, fresh);
      }
      const tryWindow = async (): Promise<LayerFeed | null> => {
        try {
          const q = new URLSearchParams({
            minlon: String(fetchGrid.bbox.minlon),
            minlat: String(fetchGrid.bbox.minlat),
            maxlon: String(fetchGrid.bbox.maxlon),
            maxlat: String(fetchGrid.bbox.maxlat),
            cols: String(fetchGrid.cols),
            rows: String(fetchGrid.rows),
          });
          const winRes = await fetch(
            `/api/layers/${encodeURIComponent(l.id)}/window?${q}`,
          );
          if (!fresh()) return null;
          if (winRes.ok) {
            const doc = cleanRaster(await winRes.json());
            const raster = doc ? standardFromWalkRaster(doc) : null;
            if (raster && raster.bytes.some((b) => b !== STANDARD_UNKNOWN)) {
              return { id: l.id, title: l.title, raster };
            }
          }
        } catch {
          if (!fresh()) return null;
        }
        return null;
      };
      const tryPoints = async (): Promise<LayerFeed | null> => {
        try {
          const res = await fetchLayerPoints(l.id, fetchedBbox);
          if (!fresh()) return null;
          if (isUsableProvenance(res.provenance) && res.points.length > 0) {
            return { id: l.id, title: l.title, points: res.points };
          }
        } catch {
          if (!fresh()) return null;
        }
        return null;
      };

      if (POINTS_FIRST_LAYERS.has(l.id)) {
        const pts = await tryPoints();
        if (pts || !fresh()) return pts;
        return tryWindow();
      }
      const win = await tryWindow();
      if (win || !fresh()) return win;
      return tryPoints();
    };

    const worker = async () => {
      while (fresh()) {
        const qPos = nextQueuePos++;
        if (qPos >= pendingIndices.length) return;
        const idx = pendingIndices[qPos];
        const layerMeta = eligible[idx];
        const outcome = await fetchOne(layerMeta);
        if (!fresh()) return;
        if (outcome) {
          setCachedFeed(`${layerMeta.id}|${bboxKey}`, outcome);
          results[idx] = outcome;
          dirtySinceFlush = true;
        }
        done += 1;
        completedSinceFlush += 1;
        setLoadedCount(done);

        if (dirtySinceFlush) {
          if (completedSinceFlush >= PROGRESSIVE_FLUSH_BATCH) {
            flushFeeds();
          } else if (!flushTimer) {
            flushTimer = setTimeout(flushFeeds, PROGRESSIVE_FLUSH_MS);
          }
        }
      }
    };

    const poolSize = Math.min(MAX_FETCH_CONCURRENCY, pendingIndices.length);
    void Promise.all(Array.from({ length: poolSize }, () => worker())).then(
      () => {
        if (!fresh()) return;
        if (flushTimer) {
          clearTimeout(flushTimer);
          flushTimer = null;
        }
        setFeeds(collectOk());
        setBuilding(false);
      },
    );

    return () => {
      cancelled = true;
      if (flushTimer) clearTimeout(flushTimer);
    };
  }, [fetchedBbox]);

  // Memoize standard raster builds on [feeds, grid] only.
  const isOverview = bboxEquals(renderBbox, fetchedBbox);
  const grid = useMemo(
    () =>
      aggregateGridFor(
        renderBbox,
        isOverview ? OVERVIEW_MAX_COLS : ZOOMED_MAX_COLS,
      ),
    [renderBbox, isOverview],
  );
  const built = useMemo(() => buildStandardRasters(feeds, grid), [feeds, grid]);
  const mask = useMemo(() => waterMaskFor(grid), [grid]);
  const titles = useMemo(() => {
    const map: Record<string, string> = {};
    for (const l of LAYERS) map[l.id] = l.title;
    for (const f of feeds) map[f.id] = f.title;
    return map;
  }, [feeds]);

  builtRef.current = built;
  titlesRef.current = titles;
  maskRef.current = mask;

  // Defer slider/toggle updates so dragging sliders stays butter-smooth.
  const deferred = useDeferredValue({ weights, pearlSynergy, hazardFloor });

  const discovery = useMemo<DiscoveryResult | null>(() => {
    if (built.length === 0) return null;
    return combineDiscoveryPillars(built, grid, deferred.weights, {
      pearlSynergy: deferred.pearlSynergy,
      hazardFloor: deferred.hazardFloor,
      water: mask,
    });
  }, [built, grid, deferred, mask]);

  // Calibrate the locked reference scale dynamically from the full fetchedBbox
  // (Tallinn overview) p5–p95 so Tallinn always spans Red -> Amber -> Green,
  // and reuse that exact scale when zoomed into a sharpened sub-bbox (0 color shift).
  const tallinnScale = useMemo<ViewportScale | null>(() => {
    if (!discovery) return tallinnScaleRef.current;
    if (isOverview) {
      const next = viewportScaleFor(discovery.field, mask);
      if (next) tallinnScaleRef.current = next;
      return next ?? tallinnScaleRef.current;
    }
    return tallinnScaleRef.current ?? viewportScaleFor(discovery.field, mask);
  }, [discovery, mask, isOverview]);

  const unlockedScaleValue = useMemo(
    () =>
      !discovery || lockedScale
        ? null
        : viewportScaleForSubBbox(discovery.field, view, mask),
    [discovery, mask, lockedScale, view],
  );
  const scale = lockedScale ? tallinnScale : unlockedScaleValue;
  scaleRef.current = scale;

  // Push updated RGBA heatmap field to ValueHeatLayer.
  useEffect(() => {
    discoveryRef.current = discovery;
    const layer = layerRef.current;
    if (!layer) return;
    if (!discovery) {
      layer.setField(null, 0, 0, [0, 0, 0, 0]);
      return;
    }
    const b = discovery.field.bbox;
    layer.setField(
      aggregateToRgba(discovery.field, scale, mask),
      discovery.field.cols,
      discovery.field.rows,
      [b.minlon, b.minlat, b.maxlon, b.maxlat],
    );
  }, [discovery, scale, mask]);

  // Mount MapLibre GL + ValueHeatLayer + hover tooltip + click inspector.
  useEffect(() => {
    let cancelled = false;
    let map: { remove: () => void } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let hoverRaf: number | null = null;
    let pendingClientX = 0;
    let pendingClientY = 0;
    const cam = initialCamera();

    (async () => {
      const maplibregl = (await import(
        "maplibre-gl"
      )) as typeof import("maplibre-gl");
      if (cancelled || !mapDiv.current) return;

      const mapObj = new maplibregl.Map({
        container: mapDiv.current,
        style: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
        center: cam.center,
        zoom: cam.zoom,
        attributionControl: { compact: true },
      });
      mapRef.current = mapObj;
      map = { remove: () => mapObj.remove() };

      const layer = new ValueHeatLayer("discovery-heat");
      layerRef.current = layer;

      mapObj.on("load", () => {
        if (cancelled) return;
        const styleLayers = mapObj.getStyle()?.layers;
        const beforeId = styleLayers?.find(
          (l) => l.type === "line" || l.type === "symbol",
        )?.id;
        try {
          if (beforeId) {
            mapObj.addLayer(
              layer as unknown as maplibregl.CustomLayerInterface,
              beforeId,
            );
          } else {
            mapObj.addLayer(
              layer as unknown as maplibregl.CustomLayerInterface,
            );
          }
        } catch {
          mapObj.addLayer(layer as unknown as maplibregl.CustomLayerInterface);
        }

        if (cam.fromUrl) {
          const vb = mapObj.getBounds();
          const nextView: BBoxLike = {
            minlon: vb.getWest(),
            minlat: vb.getSouth(),
            maxlon: vb.getEast(),
            maxlat: vb.getNorth(),
          };
          setView(nextView);
          if (shouldRefetchBbox(fetchedBboxRef.current, nextView)) {
            fetchedBboxRef.current = nextView;
            renderBboxRef.current = nextView;
            setFetchedBbox(nextView);
            setRenderBbox(nextView);
          }
        }

        const d = discoveryRef.current;
        if (d) {
          const b = d.field.bbox;
          const m = maskRef.current;
          layer.setField(
            aggregateToRgba(d.field, scaleRef.current, m),
            d.field.cols,
            d.field.rows,
            [b.minlon, b.minlat, b.maxlon, b.maxlat],
          );
        }
      });

      const schedule = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          if (cancelled) return;
          const vb = mapObj.getBounds();
          const nextView: BBoxLike = {
            minlon: vb.getWest(),
            minlat: vb.getSouth(),
            maxlon: vb.getEast(),
            maxlat: vb.getNorth(),
          };
          setView(nextView);
          const currentFetched = fetchedBboxRef.current;
          if (shouldRefetchBbox(currentFetched, nextView)) {
            fetchedBboxRef.current = nextView;
            renderBboxRef.current = nextView;
            setFetchedBbox(nextView);
            setRenderBbox(nextView);
          } else {
            const viewSpanLon = nextView.maxlon - nextView.minlon;
            const fetchedSpanLon =
              currentFetched.maxlon - currentFetched.minlon;
            const currentRender = renderBboxRef.current;
            const renderSpanLon = currentRender.maxlon - currentRender.minlon;

            if (viewSpanLon > fetchedSpanLon * 0.65) {
              if (!bboxEquals(currentRender, currentFetched)) {
                renderBboxRef.current = currentFetched;
                setRenderBbox(currentFetched);
              }
            } else if (
              viewSpanLon < renderSpanLon * 0.55 ||
              isOutsideBbox(nextView, currentRender)
            ) {
              const refined = clampPaddedBbox(nextView, currentFetched, 0.1);
              if (!bboxEquals(currentRender, refined)) {
                renderBboxRef.current = refined;
                setRenderBbox(refined);
              }
            }
          }
          try {
            const c = mapObj.getCenter();
            const z = mapObj.getZoom();
            const url = new URL(window.location.href);
            url.searchParams.set(
              "c",
              `${c.lng.toFixed(4)},${c.lat.toFixed(4)},${z.toFixed(2)}`,
            );
            window.history.replaceState(null, "", url.toString());
          } catch {
            // Best-effort deep-link sync.
          }
        }, 400);
      };

      mapObj.on("moveend", schedule);
      mapObj.on("zoomend", schedule);

      mapObj.on("click", (e) => {
        const d = discoveryRef.current;
        if (!d) return;
        const hit = inspectDiscoveryCell(
          d,
          builtRef.current,
          titlesRef.current,
          e.lngLat.lng,
          e.lngLat.lat,
          maskRef.current,
        );
        if (hit && !hit.water) {
          setSelectedSpot(hit);
        }
      });

      const canvas = mapObj.getCanvas();
      canvas.style.cursor = "crosshair";

      const runHoverInspect = () => {
        hoverRaf = null;
        if (cancelled) return;
        const tip = tipRef.current;
        const d = discoveryRef.current;
        if (!tip || !d) return;
        const rect = canvas.getBoundingClientRect();
        const ll = mapObj.unproject([
          pendingClientX - rect.left,
          pendingClientY - rect.top,
        ]);
        const hit = inspectDiscoveryCell(
          d,
          builtRef.current,
          titlesRef.current,
          ll.lng,
          ll.lat,
          maskRef.current,
        );
        if (!hit) {
          tip.style.display = "none";
          return;
        }
        tip.style.display = "block";
        const left = Math.min(
          pendingClientX - rect.left + 14,
          Math.max(8, rect.width - 280),
        );
        const top = Math.min(
          pendingClientY - rect.top + 14,
          Math.max(8, rect.height - 110),
        );
        tip.style.left = `${left}px`;
        tip.style.top = `${top}px`;

        if (hit.water) {
          tip.textContent = "Vesi";
          return;
        }

        const penaltySuffix =
          hit.hazardPenalty && hit.hazardPenalty.pointsLost > 0
            ? ` (ohupiir \u2212${hit.hazardPenalty.pointsLost})`
            : "";
        const lines: string[] = [
          `Skoor ${Math.round(hit.score)}${penaltySuffix}`,
        ];
        if (hit.topStrengths.length > 0) {
          const topTwo = hit.topStrengths
            .slice(0, 2)
            .map((s) => `${s.title} (${Math.round(s.score)})`)
            .join(", ");
          lines.push(`+ ${topTwo}`);
        }
        if (hit.topWeaknesses.length > 0) {
          const lowTwo = hit.topWeaknesses
            .slice(0, 2)
            .map((w) => `${w.title} (${Math.round(w.score)})`)
            .join(", ");
          lines.push(`\u2212 ${lowTwo}`);
        } else if (hit.hazardPenalty) {
          lines.push(
            `\u2212 ${hit.hazardPenalty.title} (${Math.round(hit.hazardPenalty.score)})`,
          );
        }
        tip.textContent = lines.join("\n");
      };

      canvas.addEventListener("mousemove", (e: MouseEvent) => {
        pendingClientX = e.clientX;
        pendingClientY = e.clientY;
        if (hoverRaf === null) {
          hoverRaf = requestAnimationFrame(runHoverInspect);
        }
      });

      canvas.addEventListener("mouseleave", () => {
        if (hoverRaf !== null) {
          cancelAnimationFrame(hoverRaf);
          hoverRaf = null;
        }
        if (tipRef.current) tipRef.current.style.display = "none";
      });
    })();

    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      if (hoverRaf !== null) cancelAnimationFrame(hoverRaf);
      layerRef.current = null;
      mapRef.current = null;
      try {
        map?.remove();
      } catch {
        // Map teardown race.
      }
    };
  }, []);

  // Recompute live inspection for the selected spot when weights/synergy change.
  const activeInspection = useMemo<DiscoveryCellInspection | null>(() => {
    if (!selectedSpot) return null;
    if (!discovery) return selectedSpot;
    const live = inspectDiscoveryCell(
      discovery,
      built,
      titles,
      selectedSpot.lon,
      selectedSpot.lat,
      mask,
    );
    return live && !live.water ? live : selectedSpot;
  }, [selectedSpot, discovery, built, titles, mask]);

  // Resolve live inspections for pinned spots (falling back to snapshot if panned away).
  const resolvedPinned = useMemo(() => {
    return pinnedSpots.map((spot) => {
      if (!discovery) return { ...spot, data: spot.snapshot };
      const live = inspectDiscoveryCell(
        discovery,
        built,
        titles,
        spot.lon,
        spot.lat,
        mask,
      );
      return { ...spot, data: live && !live.water ? live : spot.snapshot };
    });
  }, [pinnedSpots, discovery, built, titles, mask]);

  const applyPreset = useCallback((presetId: string) => {
    const preset = DISCOVERY_PRESETS.find((p) => p.id === presetId);
    if (!preset) return;
    setWeights({ ...preset.weights });
    setPearlSynergy(preset.pearlSynergy);
    prevWeightsRef.current = {};
    setActivePreset(preset.id);
  }, []);

  const togglePillar = useCallback((id: DiscoveryPillarId, fallback: number) => {
    setWeights((prev) => {
      const current = prev[id];
      if (current > 0) {
        prevWeightsRef.current[id] = current;
        return { ...prev, [id]: 0 };
      }
      const restored = prevWeightsRef.current[id] ?? fallback;
      return { ...prev, [id]: restored > 0 ? restored : fallback };
    });
    setActivePreset(null);
  }, []);

  const updatePillarWeight = useCallback(
    (id: DiscoveryPillarId, value: number) => {
      setWeights((prev) => ({ ...prev, [id]: value }));
      if (value > 0) prevWeightsRef.current[id] = value;
      setActivePreset(null);
    },
    [],
  );

  const resetAll = useCallback(() => {
    setWeights({ ...DEFAULT_PILLAR_WEIGHTS });
    setPearlSynergy(0.5);
    setHazardFloor(true);
    setLockedScale(true);
    setActivePreset("balanced");
    prevWeightsRef.current = {};
  }, []);

  const focusMap = useCallback((center: [number, number], zoom: number) => {
    mapRef.current?.flyTo({ center, zoom, duration: 550 });
  }, []);

  const isSelectedPinned = useMemo(() => {
    if (!activeInspection) return false;
    return pinnedSpots.some(
      (p) =>
        Math.abs(p.lon - activeInspection.lon) < 1e-4 &&
        Math.abs(p.lat - activeInspection.lat) < 1e-4,
    );
  }, [activeInspection, pinnedSpots]);

  const pinSelectedSpot = useCallback(() => {
    if (!activeInspection || isSelectedPinned || pinnedSpots.length >= MAX_PINNED) {
      return;
    }
    const seq = pinSeqRef.current++;
    setPinnedSpots((prev) => [
      ...prev,
      {
        id: `pin-${seq}`,
        label: `Koht #${seq}`,
        lon: activeInspection.lon,
        lat: activeInspection.lat,
        snapshot: activeInspection,
      },
    ]);
  }, [activeInspection, isSelectedPinned, pinnedSpots.length]);

  const removePinnedSpot = useCallback((id: string) => {
    setPinnedSpots((prev) => prev.filter((p) => p.id !== id));
  }, []);

  const closeInspector = useCallback(() => {
    setSelectedSpot(null);
  }, []);

  const flyToPinned = useCallback((spot: PinnedSpot) => {
    const map = mapRef.current;
    if (!map) return;
    map.flyTo({
      center: [spot.lon, spot.lat],
      zoom: Math.max(map.getZoom(), 13.5),
      duration: 500,
    });
  }, []);

  return (
    <div
      style={{
        display: "flex",
        width: "100vw",
        height: "100vh",
        overflow: "hidden",
        background: "#f8fafc",
        color: "#0f172a",
      }}
    >
      {/* Left collapsible control sidebar */}
      {sidebarOpen && (
        <aside
          aria-label="Avastuskaardi seaded"
          style={{
            width: 344,
            minWidth: 320,
            maxWidth: "88vw",
            height: "100vh",
            overflowY: "auto",
            background: "#ffffff",
            borderRight: "1px solid #e2e8f0",
            padding: "14px 16px 20px",
            display: "flex",
            flexDirection: "column",
            gap: 14,
            zIndex: 10,
            boxShadow: "2px 0 12px rgba(15, 23, 42, 0.05)",
          }}
        >
          {/* Header + collapse toggle */}
          <div
            style={{
              display: "flex",
              alignItems: "flex-start",
              justifyContent: "space-between",
              gap: 8,
            }}
          >
            <div>
              <h1
                style={{
                  fontSize: "1.12rem",
                  lineHeight: 1.25,
                  fontWeight: 700,
                  margin: 0,
                  color: "#0f172a",
                }}
              >
                Tallinna elukeskkonna avastuskaart
              </h1>
              <p
                style={{
                  fontSize: "0.78rem",
                  lineHeight: 1.35,
                  color: "#64748b",
                  margin: "4px 0 0",
                }}
              >
                Leia peidetud pärlid — objektiivne baas + sinu eelistused
              </p>
            </div>
            <button
              type="button"
              onClick={() => setSidebarOpen(false)}
              title="Peida külgpaneel"
              aria-label="Peida külgpaneel"
              style={{
                padding: "4px 8px",
                fontSize: "0.8rem",
                borderRadius: 6,
                border: "1px solid #e2e8f0",
                background: "#f8fafc",
                color: "#475569",
                flexShrink: 0,
              }}
            >
              ‹
            </button>
          </div>

          {/* Compact nav links */}
          <nav
            aria-label="Vaated"
            style={{
              display: "flex",
              flexWrap: "wrap",
              gap: 10,
              fontSize: "0.78rem",
              paddingBottom: 10,
              borderBottom: "1px solid #f1f5f9",
            }}
          >
            <Link
              href="/layers"
              style={{ color: "#1d4ed8", textDecoration: "none", fontWeight: 500 }}
            >
              Kihid (170+)
            </Link>
            <Link
              href="/layers/aggregate"
              style={{ color: "#1d4ed8", textDecoration: "none", fontWeight: 500 }}
            >
              Ekspertvaade
            </Link>
            <Link
              href="/listings"
              style={{ color: "#1d4ed8", textDecoration: "none", fontWeight: 500 }}
            >
              Kuulutused
            </Link>
          </nav>

          {/* Live status line */}
          <div
            aria-live="polite"
            style={{
              fontSize: "0.76rem",
              padding: "6px 10px",
              borderRadius: 8,
              background: building ? "#eff6ff" : "#f0fdf4",
              border: building ? "1px solid #bfdbfe" : "1px solid #bbf7d0",
              color: building ? "#1e40af" : "#166534",
              fontWeight: 500,
            }}
          >
            {building
              ? `Laen Tallinna kihte… ${loadedCount}/${totalCount}`
              : `${discovery?.activeLayerCount ?? feeds.length} kihti aktiivne · ruudustik ${grid.cols}×${grid.rows}`}
          </div>

          {/* 5 Presets */}
          <PresetBar activePreset={activePreset} onApplyPreset={applyPreset} />

          {/* 7 Pillar controls */}
          <section aria-label="7 elukeskkonna sammast">
            <div
              style={{
                fontSize: "0.72rem",
                fontWeight: 700,
                textTransform: "uppercase",
                letterSpacing: "0.04em",
                color: "#64748b",
                marginBottom: 6,
              }}
            >
              Sammaste kaalud
            </div>
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {DISCOVERY_PILLAR_DEFS.map((def) => (
                <PillarSliderRow
                  key={def.id}
                  id={def.id}
                  label={def.label}
                  description={def.description}
                  defaultWeight={def.defaultWeight}
                  weight={weights[def.id]}
                  onToggle={togglePillar}
                  onWeightChange={updatePillarWeight}
                />
              ))}
            </div>
          </section>

          {/* Discovery modifiers */}
          <section
            aria-label="Avastuse modifikaatorid"
            style={{
              padding: "10px 12px",
              borderRadius: 10,
              background: "#f8fafc",
              border: "1px solid #e2e8f0",
              display: "flex",
              flexDirection: "column",
              gap: 10,
            }}
          >
            <div>
              <div
                style={{
                  display: "flex",
                  justifyContent: "space-between",
                  alignItems: "center",
                  fontSize: "0.8rem",
                  fontWeight: 600,
                  marginBottom: 4,
                }}
              >
                <label htmlFor="pearl-synergy-slider">Pärli-sünergia</label>
                <span style={{ fontVariantNumeric: "tabular-nums", color: "#15803d" }}>
                  {Math.round(pearlSynergy * 100)}%
                </span>
              </div>
              <input
                id="pearl-synergy-slider"
                type="range"
                min={0}
                max={1}
                step={0.1}
                value={pearlSynergy}
                onChange={(e) => {
                  setPearlSynergy(Number(e.target.value));
                  setActivePreset(null);
                }}
                style={{ width: "100%", accentColor: "#15803d" }}
              />
              <p style={{ fontSize: "0.71rem", color: "#64748b", margin: "2px 0 0" }}>
                Tõstab esile taskud, kus 3+ sammast on samaaegselt tugevad.
              </p>
            </div>

            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                fontSize: "0.8rem",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={hazardFloor}
                onChange={(e) => setHazardFloor(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <span>
                <strong>Objektiivne ohupiir</strong>
                <span
                  style={{
                    display: "block",
                    fontSize: "0.71rem",
                    color: "#64748b",
                  }}
                >
                  Summutab Seveso, üleujutuse ja ekstreemse müra alad.
                </span>
              </span>
            </label>

            <label
              style={{
                display: "flex",
                alignItems: "flex-start",
                gap: 8,
                fontSize: "0.8rem",
                cursor: "pointer",
              }}
            >
              <input
                type="checkbox"
                checked={lockedScale}
                onChange={(e) => setLockedScale(e.target.checked)}
                style={{ marginTop: 2 }}
              />
              <span>
                <strong>Fikseeritud Tallinna skaala</strong>
                <span
                  style={{
                    display: "block",
                    fontSize: "0.71rem",
                    color: "#64748b",
                  }}
                >
                  Hoiab värviskaala sisse suumides paigal — roheline jääb
                  roheliseks.
                </span>
              </span>
            </label>

            <button
              type="button"
              onClick={resetAll}
              style={{
                padding: "6px 10px",
                fontSize: "0.8rem",
                fontWeight: 600,
                borderRadius: 8,
                border: "1px solid #cbd5e1",
                background: "#ffffff",
                color: "#334155",
              }}
            >
              Lähtesta
            </button>
          </section>
        </aside>
      )}

      {/* Right full-bleed map area */}
      <div
        style={{
          flex: 1,
          position: "relative",
          height: "100vh",
          minWidth: 0,
        }}
      >
        <div ref={mapDiv} style={{ width: "100%", height: "100%" }} />

        {/* Hover tooltip */}
        <div
          ref={tipRef}
          style={{
            display: "none",
            position: "absolute",
            pointerEvents: "none",
            background: "rgba(15, 23, 42, 0.92)",
            color: "#f8fafc",
            padding: "6px 10px",
            borderRadius: 8,
            fontSize: "0.76rem",
            lineHeight: 1.4,
            whiteSpace: "pre-line",
            maxWidth: 300,
            zIndex: 25,
            boxShadow: "0 4px 14px rgba(0, 0, 0, 0.25)",
          }}
        />

        {/* Top-left floating quick-focus chips (+ sidebar reopen button when collapsed) */}
        <div
          aria-label="Kiirfookus"
          style={{
            position: "absolute",
            top: 12,
            left: 12,
            right: activeInspection ? 356 : 12,
            display: "flex",
            flexWrap: "wrap",
            gap: 6,
            zIndex: 15,
            pointerEvents: "none",
          }}
        >
          {!sidebarOpen && (
            <button
              type="button"
              onClick={() => setSidebarOpen(true)}
              style={{
                pointerEvents: "auto",
                padding: "5px 10px",
                fontSize: "0.78rem",
                fontWeight: 600,
                borderRadius: 999,
                border: "1px solid #cbd5e1",
                background: "#0f172a",
                color: "#ffffff",
                boxShadow: "0 2px 8px rgba(15, 23, 42, 0.18)",
              }}
            >
              ☰ Filtrid
            </button>
          )}
          {FOCUS_CHIPS.map((chip) => (
            <button
              key={chip.label}
              type="button"
              onClick={() => focusMap(chip.center, chip.zoom)}
              style={{
                pointerEvents: "auto",
                padding: "5px 10px",
                fontSize: "0.77rem",
                fontWeight: 500,
                borderRadius: 999,
                border: "1px solid rgba(203, 213, 225, 0.9)",
                background: "rgba(255, 255, 255, 0.93)",
                color: "#0f172a",
                boxShadow: "0 2px 6px rgba(15, 23, 42, 0.1)",
                backdropFilter: "blur(6px)",
              }}
            >
              {chip.label}
            </button>
          ))}
        </div>

        {/* Bottom-left compact legend */}
        <div
          aria-label="Kaardi legend"
          style={{
            position: "absolute",
            bottom: 14,
            left: 12,
            zIndex: 15,
            background: "rgba(255, 255, 255, 0.94)",
            border: "1px solid #e2e8f0",
            borderRadius: 10,
            padding: "8px 12px",
            boxShadow: "0 2px 10px rgba(15, 23, 42, 0.12)",
            backdropFilter: "blur(6px)",
            fontSize: "0.72rem",
            color: "#334155",
            minWidth: 220,
          }}
        >
          <div
            style={{
              height: 8,
              borderRadius: 999,
              background:
                "linear-gradient(90deg, #dc2626 0%, #f59e0b 50%, #16a34a 100%)",
              marginBottom: 4,
            }}
          />
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              fontWeight: 500,
            }}
          >
            <span>Nõrgem</span>
            <span>Keskmine</span>
            <span style={{ color: "#15803d", fontWeight: 700 }}>Pärl</span>
          </div>
          <div
            style={{
              display: "flex",
              alignItems: "center",
              justifyContent: "space-between",
              marginTop: 6,
              paddingTop: 5,
              borderTop: "1px solid #f1f5f9",
              fontSize: "0.7rem",
              color: "#64748b",
            }}
          >
            <span style={{ display: "inline-flex", alignItems: "center", gap: 5 }}>
              <span
                style={{
                  width: 10,
                  height: 10,
                  borderRadius: 3,
                  background: "#3b82f6",
                  display: "inline-block",
                }}
              />
              Vesi
            </span>
            <span>Kliki kaardil: &ldquo;Miks see koht?&rdquo;</span>
          </div>
        </div>

        {/* Click-anywhere "Miks see koht?" Inspector Card */}
        {activeInspection && (
          <InspectorCard
            inspection={activeInspection}
            hasPinned={resolvedPinned.length > 0}
            isPinned={isSelectedPinned}
            pinnedCount={pinnedSpots.length}
            onClose={closeInspector}
            onPin={pinSelectedSpot}
          />
        )}

        {/* Pinned Spots Side-by-Side Comparison Table */}
        {resolvedPinned.length > 0 && (
          <section
            aria-label="Kinnitatud kohtade võrdlus"
            style={{
              position: "absolute",
              bottom: 14,
              right: 12,
              maxWidth: "calc(100% - 260px)",
              overflowX: "auto",
              zIndex: 20,
              background: "rgba(255, 255, 255, 0.97)",
              border: "1px solid #e2e8f0",
              borderRadius: 12,
              padding: "10px 12px",
              boxShadow: "0 8px 24px rgba(15, 23, 42, 0.16)",
              backdropFilter: "blur(8px)",
            }}
          >
            <div
              style={{
                display: "flex",
                justifyContent: "space-between",
                alignItems: "center",
                marginBottom: 6,
                gap: 12,
              }}
            >
              <strong style={{ fontSize: "0.8rem", color: "#0f172a" }}>
                Võrdlus ({resolvedPinned.length}/{MAX_PINNED})
              </strong>
              <button
                type="button"
                onClick={() => setPinnedSpots([])}
                style={{
                  padding: "2px 7px",
                  fontSize: "0.72rem",
                  borderRadius: 6,
                  border: "1px solid #e2e8f0",
                  background: "#f8fafc",
                  color: "#475569",
                }}
              >
                Tühjenda
              </button>
            </div>
            <table
              style={{
                borderCollapse: "collapse",
                fontSize: "0.73rem",
                whiteSpace: "nowrap",
              }}
            >
              <thead>
                <tr style={{ borderBottom: "1px solid #e2e8f0", color: "#64748b" }}>
                  <th style={{ textAlign: "left", padding: "3px 8px 4px 0" }}>
                    Koht
                  </th>
                  <th style={{ textAlign: "right", padding: "3px 6px 4px" }}>
                    Skoor
                  </th>
                  {DISCOVERY_PILLAR_DEFS.map((def) => (
                    <th
                      key={def.id}
                      style={{ textAlign: "right", padding: "3px 6px 4px" }}
                    >
                      {def.shortLabel}
                    </th>
                  ))}
                  <th style={{ padding: "3px 0 4px 4px" }} />
                </tr>
              </thead>
              <tbody>
                {resolvedPinned.map((spot) => {
                  const tone = scoreTone(spot.data.score);
                  return (
                    <tr
                      key={spot.id}
                      style={{ borderBottom: "1px solid #f1f5f9" }}
                    >
                      <td style={{ padding: "4px 8px 4px 0" }}>
                        <button
                          type="button"
                          onClick={() => flyToPinned(spot)}
                          title="Lenda kaardil sellele kohale"
                          style={{
                            border: "none",
                            background: "transparent",
                            padding: 0,
                            color: "#1d4ed8",
                            fontWeight: 600,
                            fontSize: "0.74rem",
                            textAlign: "left",
                            cursor: "pointer",
                          }}
                        >
                          {spot.label}{" "}
                          <span style={{ color: "#64748b", fontWeight: 400 }}>
                            ({spot.lat.toFixed(3)}, {spot.lon.toFixed(3)})
                          </span>
                        </button>
                      </td>
                      <td
                        style={{
                          textAlign: "right",
                          padding: "4px 6px",
                          fontVariantNumeric: "tabular-nums",
                        }}
                      >
                        <span
                          style={{
                            padding: "1px 6px",
                            borderRadius: 6,
                            background: tone.bg,
                            color: tone.fg,
                            fontWeight: 700,
                          }}
                        >
                          {Math.round(spot.data.score)}
                        </span>
                      </td>
                      {spot.data.pillars.map((p) => {
                        const s = p.score !== null ? Math.round(p.score) : null;
                        return (
                          <td
                            key={p.id}
                            style={{
                              textAlign: "right",
                              padding: "4px 6px",
                              fontVariantNumeric: "tabular-nums",
                              color:
                                s === null
                                  ? "#94a3b8"
                                  : s >= 65
                                    ? "#15803d"
                                    : s < 40
                                      ? "#b91c1c"
                                      : "#334155",
                              fontWeight: s !== null && s >= 65 ? 600 : 400,
                            }}
                          >
                            {s !== null ? s : "—"}
                          </td>
                        );
                      })}
                      <td style={{ padding: "4px 0 4px 4px" }}>
                        <button
                          type="button"
                          aria-label={`Eemalda ${spot.label}`}
                          onClick={() => removePinnedSpot(spot.id)}
                          style={{
                            padding: "1px 6px",
                            fontSize: "0.75rem",
                            borderRadius: 5,
                            border: "1px solid #e2e8f0",
                            background: "#f8fafc",
                            color: "#64748b",
                          }}
                        >
                          ×
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </section>
        )}
      </div>
    </div>
  );
}
