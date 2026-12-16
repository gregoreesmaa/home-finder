"use client";

// Combined aggregate agreement view (#810): sibling of /layers rendering
// ALL goodness layers on one shared standard-raster grid (#809),
// combined live with user-adjustable per-layer weights and switchable
// combine modes. Green = layers agree good, red = agree bad,
// orange = contested (~50/50 or split). Cells no layer covers render
// no-data (transparent), never mid-orange; layers without live data
// are excluded and named, never faked in. #819: the gradient
// recalibrates to the visible extent (best visible = green) and layer
// weights multiply with per-category multipliers.

import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import "maplibre-gl/dist/maplibre-gl.css";
import { ValueHeatLayer } from "../../../components/ValueHeatLayer";
import { ESTONIA_BBOX } from "../../../lib/heatmap";
import {
  LAYERS,
  bonusSpecFor,
  cleanRaster,
  fetchLayerPoints,
  type BBoxLike,
  type LayerId,
  type LayerPoint,
  type LayerProvenance,
} from "../../../lib/layers";
import {
  STANDARD_UNKNOWN,
  standardFromWalkRaster,
  type StandardRaster,
} from "../../../lib/standardRaster";
import {
  buildStandardRasters,
  explainAggregateCell,
  recombineCached,
  type BuiltRaster,
} from "../../../lib/aggregateBuild";
import {
  COMBINE_MODES,
  COMBINE_MODE_LABEL,
  aggregateGridFor,
  aggregateToRgba,
  sampleAggregate,
  viewportScaleFor,
  type AggregateField,
  type CombineMode,
} from "../../../lib/aggregateRaster";
import {
  AGGREGATE_PRESETS,
  CATEGORIES,
  CATEGORY_LABEL,
  DEFAULT_CATEGORY_MULTIPLIERS,
  DEFAULT_WEIGHTS,
  LAYER_CATEGORY,
  STORE_KEY,
  WEIGHT_MAX,
  WEIGHT_STEP,
  applyPreset,
  cleanFactorMap,
  effectiveWeight,
  parseStoredAggregate,
  toggleFactor,
  type AggregateCategory,
} from "../../../lib/aggregateWeights";
import { waterMaskFor } from "../../../lib/waterMask";

const ESTONIA_CENTER: [number, number] = [25.0, 58.75];
const ESTONIA_ZOOM = 7;
const MAX_FETCH_CONCURRENCY = 12;

// `parks` uses the server-side private-garden-filtered points endpoint rather
// than the stale pre-fix offline walk raster.
const POINTS_FIRST_LAYERS = new Set<LayerId>(["parks"]);

// Taste-only tint layers have no scored points or walk raster; skip them
// before fetching so /layers/aggregate does not fire wasted HTTP 500 requests.
const TASTE_ONLY_LAYERS = new Set<LayerId>(["relief", "canopy"]);

const FOCUS_PRESETS: readonly {
  label: string;
  center: [number, number];
  zoom: number;
}[] = [
  { label: "Tallinn", center: [24.7536, 59.437], zoom: 11.2 },
  { label: "Kesklinn / Kalamaja", center: [24.745, 59.438], zoom: 13 },
  { label: "Kogu Eesti", center: ESTONIA_CENTER, zoom: ESTONIA_ZOOM },
];

/** Parse optional deep-link camera (?c=lon,lat,z); falls back to Estonia. */
function initialCamera(): {
  center: [number, number];
  zoom: number;
  fromUrl: boolean;
} {
  if (typeof window === "undefined") {
    return { center: ESTONIA_CENTER, zoom: ESTONIA_ZOOM, fromUrl: false };
  }
  const parts = new URLSearchParams(window.location.search)
    .get("c")
    ?.split(",")
    .map(Number);
  if (!parts || parts.length !== 3 || !parts.every(Number.isFinite)) {
    return { center: ESTONIA_CENTER, zoom: ESTONIA_ZOOM, fromUrl: false };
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
    return { center: ESTONIA_CENTER, zoom: ESTONIA_ZOOM, fromUrl: false };
  }
  return { center: [lon, lat], zoom, fromUrl: true };
}

/** Layers whose fetch returned usable scored coverage (points or window raster). */
interface LayerFeed {
  id: LayerId;
  title: string;
  points?: LayerPoint[];
  raster?: StandardRaster;
}

/** Provenance values that carry real reads (demo = fallback, excluded). */
function isUsableProvenance(p: LayerProvenance): boolean {
  return p === "live" || p === "cache" || p === "stale" || p === "snapshot" || p === "empty";
}

interface LayerRowProps {
  id: LayerId;
  title: string;
  checked: boolean;
  value: number;
  effective: number;
  onToggle: (id: LayerId) => void;
  onWeight: (id: LayerId, value: number) => void;
}

// #830: memoised so a slider tick re-renders only the edited row, not
// all ~115. Props are primitives + stable callbacks, so the memo check
// is cheap and effective.
const LayerRow = memo(function LayerRow({
  id,
  title,
  checked,
  value,
  effective,
  onToggle,
  onWeight,
}: LayerRowProps) {
  return (
    <li style={{ breakInside: "avoid", margin: "4px 0" }}>
      <label>
        <input
          type="checkbox"
          checked={checked}
          aria-label={`${title} sees/väljas`}
          onChange={() => onToggle(id)}
        />{" "}
        {title}{" "}
        <input
          type="range"
          min={0}
          max={WEIGHT_MAX}
          step={WEIGHT_STEP}
          value={value}
          aria-label={`${title} kaal`}
          onChange={(e) => onWeight(id, Number(e.target.value))}
        />{" "}
        ×{effective}
      </label>
    </li>
  );
});

function loadStored(): {
  weights: Record<string, number>;
  multipliers: Record<string, number>;
  mode: CombineMode;
  prevWeights: Record<string, number>;
  prevMultipliers: Record<string, number>;
  expanded: string[];
} | null {
  try {
    const raw = window.localStorage.getItem(STORE_KEY);
    if (!raw) return null;
    // Unreadable v2 blob (or anything unexpected) -> null, and the
    // caller falls back to shipped defaults. The legacy hf-aggregate-v1
    // key is deliberately never read: it has no category multipliers.
    // Extra fields (prev, expanded) are optional: old blobs load fine.
    const json: unknown = JSON.parse(raw);
    const parsed = parseStoredAggregate(json);
    if (!parsed) return null;
    const mode: CombineMode = COMBINE_MODES.includes(parsed.mode as CombineMode)
      ? (parsed.mode as CombineMode)
      : "average";
    const body = json as {
      prev?: { weights?: unknown; multipliers?: unknown };
      expanded?: unknown;
    };
    const expanded = Array.isArray(body.expanded)
      ? body.expanded.filter((c): c is string => typeof c === "string")
      : [];
    return {
      weights: parsed.weights,
      multipliers: parsed.multipliers,
      mode,
      prevWeights: cleanFactorMap(body.prev?.weights),
      prevMultipliers: cleanFactorMap(body.prev?.multipliers),
      expanded,
    };
  } catch {
    return null;
  }
}

export default function AggregatePage() {
  const [view, setView] = useState<BBoxLike>(ESTONIA_BBOX);
  const [feeds, setFeeds] = useState<LayerFeed[]>([]);
  const [excluded, setExcluded] = useState<string[]>([]);
  const [loadedCount, setLoadedCount] = useState(0);
  const [totalCount, setTotalCount] = useState(0);
  const [building, setBuilding] = useState(false);
  const [weights, setWeights] = useState<Record<string, number>>({ ...DEFAULT_WEIGHTS });
  const [multipliers, setMultipliers] = useState<Record<string, number>>({
    ...DEFAULT_CATEGORY_MULTIPLIERS,
  });
  const [mode, setMode] = useState<CombineMode>("average");
  const [activePreset, setActivePreset] = useState<string | null>(null);
  // Expanded categories (collapsed by default) + last-nonzero stash
  // for the checkmark toggles (#825). The stash persists so re-check
  // restores the pre-uncheck value even across reloads.
  const [expanded, setExpanded] = useState<Record<string, boolean>>({});
  const prevRef = useRef<{
    weights: Record<string, number>;
    multipliers: Record<string, number>;
  }>({ weights: {}, multipliers: {} });

  const mapDiv = useRef<HTMLDivElement>(null);
  const mapRef = useRef<import("maplibre-gl").Map | null>(null);
  const tipRef = useRef<HTMLDivElement>(null);
  const layerRef = useRef<ValueHeatLayer | null>(null);
  const fieldRef = useRef<AggregateField | null>(null);
  const maskRef = useRef<Uint8Array | null>(null);
  const builtRef = useRef<BuiltRaster[]>([]);
  const titlesRef = useRef<Record<string, string>>({});
  const hydratedRef = useRef(false);
  const requestRef = useRef(0);

  // Restore persisted weights + multipliers + mode once (client only).
  // Anything unreadable falls back to the shipped defaults above.
  useEffect(() => {
    const stored = loadStored();
    if (stored) {
      setWeights({ ...DEFAULT_WEIGHTS, ...stored.weights });
      setMultipliers({ ...DEFAULT_CATEGORY_MULTIPLIERS, ...stored.multipliers });
      setMode(stored.mode);
      prevRef.current = {
        weights: stored.prevWeights,
        multipliers: stored.prevMultipliers,
      };
      const open: Record<string, boolean> = {};
      for (const c of stored.expanded) open[c] = true;
      setExpanded(open);
    }
    return () => {
      hydratedRef.current = false;
    };
  }, []);

  // Persist on every change after initial hydration (cheap: one small JSON blob).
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
          multipliers,
          mode,
          prev: prevRef.current,
          expanded: Object.keys(expanded).filter((c) => expanded[c]),
        }),
      );
    } catch {
      // Private mode etc: persistence is a nicety, never a blocker.
    }
  }, [weights, multipliers, mode, expanded]);

  // Fetch every layer's prebuilt window raster first (falling back to
  // points when /window returns non-OK or all-unknown; `parks` uses
  // filtered points first) for the settled view with bounded concurrency.
  // Pins layers and taste-only layers (relief, canopy) have no scored
  // field and are skipped before any fetch; demo/empty fetches with no
  // window raster are excluded after (nodata honesty).
  useEffect(() => {
    let cancelled = false;
    const id = ++requestRef.current;
    const fresh = () => !cancelled && id === requestRef.current;
    const eligible = LAYERS.filter((l) => {
      if (TASTE_ONLY_LAYERS.has(l.id)) return false;
      try {
        return bonusSpecFor(l.id).kind !== "pins";
      } catch {
        return false;
      }
    });
    const fetchGrid = aggregateGridFor(view);
    setTotalCount(eligible.length);
    setLoadedCount(0);
    setBuilding(true);
    let done = 0;
    let nextIdx = 0;
    type FetchOutcome = { feed: LayerFeed } | { excluded: string } | null;
    const results: FetchOutcome[] = new Array(eligible.length).fill(null);

    const fetchOne = async (
      l: (typeof eligible)[number],
    ): Promise<FetchOutcome> => {
      const tryWindow = async (): Promise<FetchOutcome> => {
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
              return { feed: { id: l.id, title: l.title, raster } };
            }
          }
        } catch {
          if (!fresh()) return null;
        }
        return null;
      };
      const tryPoints = async (): Promise<FetchOutcome> => {
        try {
          const res = await fetchLayerPoints(l.id, view);
          if (!fresh()) return null;
          if (isUsableProvenance(res.provenance) && res.points.length > 0) {
            return { feed: { id: l.id, title: l.title, points: res.points } };
          }
        } catch {
          if (!fresh()) return null;
        }
        return null;
      };

      if (POINTS_FIRST_LAYERS.has(l.id)) {
        const pts = await tryPoints();
        if (pts || !fresh()) return pts;
        const win = await tryWindow();
        if (win || !fresh()) return win;
        return { excluded: l.title };
      }
      const win = await tryWindow();
      if (win || !fresh()) return win;
      const pts = await tryPoints();
      if (pts || !fresh()) return pts;
      return { excluded: l.title };
    };

    const worker = async () => {
      while (fresh()) {
        const idx = nextIdx++;
        if (idx >= eligible.length) return;
        const outcome = await fetchOne(eligible[idx]);
        if (!fresh()) return;
        results[idx] = outcome;
        done += 1;
        setLoadedCount(done);
      }
    };

    const poolSize = Math.min(MAX_FETCH_CONCURRENCY, eligible.length);
    void Promise.all(Array.from({ length: poolSize }, () => worker())).then(
      () => {
        if (!fresh()) return;
        const ok: LayerFeed[] = [];
        const out: string[] = [];
        for (const r of results) {
          if (!r) continue;
          if ("feed" in r) ok.push(r.feed);
          else out.push(r.excluded);
        }
        setFeeds(ok);
        setExcluded(out);
        setBuilding(false);
      },
    );
    return () => {
      cancelled = true;
    };
  }, [view]);

  // Shared grid + per-layer standard rasters + combine (#830).
  // Raster builds (~115 EDT splats over ~23k cells, ~110 ms) are
  // memoised on [feeds, grid] only, so checkbox/slider/mode edits skip
  // them and re-run just the combine (~25 ms) over cached rasters.
  // The combine reads DEFERRED weights: the dragged control re-renders
  // urgently (slider tracks the pointer) while rapid ticks coalesce
  // into one combine+paint per settled value. Math is unchanged — the
  // same builders and combineStandardRasters run, only less often.
  const grid = useMemo(() => aggregateGridFor(view), [view]);
  const built = useMemo(() => buildStandardRasters(feeds, grid), [feeds, grid]);
  const titles = useMemo(() => {
    const map: Record<string, string> = {};
    for (const l of LAYERS) map[l.id] = l.title;
    for (const f of feeds) map[f.id] = f.title;
    return map;
  }, [feeds]);
  builtRef.current = built;
  titlesRef.current = titles;
  const deferred = useDeferredValue({ weights, multipliers, mode });
  const aggregate = useMemo<AggregateField | null>(
    () =>
      recombineCached(
        built,
        grid,
        deferred.weights,
        deferred.multipliers,
        deferred.mode,
      ),
    [built, grid, deferred],
  );

  // Open-water mask (#821): sea/lakes excluded from the scale and
  // painted blue. Built from the grid (same memo scope as the field),
  // so pan/zoom rebuild it with the settled view.
  const mask = useMemo(() => waterMaskFor(grid), [grid]);

  // Viewport-recalibrated gradient (#819): normalize to the visible
  // extent so green = best visible cell, red = worst visible cell.
  // Derived from the field, which rebuilds per debounced view, so pan
  // and zoom re-recalibrate with the 600 ms settled-view schedule.
  // Water cells never enter the scale (#821).
  const scale = useMemo(
    () => (aggregate ? viewportScaleFor(aggregate, mask) : null),
    [aggregate, mask],
  );

  useEffect(() => {
    fieldRef.current = aggregate;
    maskRef.current = mask;
    const layer = layerRef.current;
    if (!layer) return;
    if (!aggregate) {
      layer.setField(null, 0, 0, [0, 0, 0, 0]);
      return;
    }
    const b = aggregate.bbox;
    layer.setField(
      aggregateToRgba(aggregate, scale, mask),
      aggregate.cols,
      aggregate.rows,
      [b.minlon, b.minlat, b.maxlon, b.maxlat],
    );
  }, [aggregate, scale, mask]);

  // Map shell: base map + one agreement overlay + hover readout +
  // settled-view reports (debounced, like ValueHeatMap's schedule).
  useEffect(() => {
    let cancelled = false;
    let map: { remove: () => void } | null = null;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const cam = initialCamera();
    (async () => {
      const maplibregl = (await import("maplibre-gl")) as typeof import("maplibre-gl");
      if (cancelled || !mapDiv.current) return;
      const mapObj = new maplibregl.Map({
        container: mapDiv.current,
        style: "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json",
        center: cam.center,
        zoom: cam.zoom,
        // Compact attribution: the v4 <details> attribution would
        // otherwise spill over the weight list below the map.
        attributionControl: { compact: true },
      });
      mapRef.current = mapObj;
      map = { remove: () => mapObj.remove() };
      const layer = new ValueHeatLayer("aggregate-heat");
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
            mapObj.addLayer(layer as unknown as maplibregl.CustomLayerInterface);
          }
        } catch {
          mapObj.addLayer(layer as unknown as maplibregl.CustomLayerInterface);
        }
        // If opened via ?c=lon,lat,z deep-link, immediately sync view to
        // the map's initial bounds instead of waiting for a move event.
        if (cam.fromUrl) {
          const vb = mapObj.getBounds();
          setView({
            minlon: vb.getWest(),
            minlat: vb.getSouth(),
            maxlon: vb.getEast(),
            maxlat: vb.getNorth(),
          });
        }
        // Paint the field computed before the map finished loading
        // (recalibrated like the live path: best visible = green,
        // water masked like the live path).
        const f = fieldRef.current;
        if (f) {
          const b = f.bbox;
          const m = maskRef.current;
          layer.setField(
            aggregateToRgba(f, viewportScaleFor(f, m), m),
            f.cols,
            f.rows,
            [b.minlon, b.minlat, b.maxlon, b.maxlat],
          );
        }
      });
      const schedule = () => {
        if (timer) clearTimeout(timer);
        timer = setTimeout(() => {
          if (cancelled) return;
          const vb = mapObj.getBounds();
          setView({
            minlon: vb.getWest(),
            minlat: vb.getSouth(),
            maxlon: vb.getEast(),
            maxlat: vb.getNorth(),
          });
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
            // History API restricted: deep-link sync is best-effort.
          }
        }, 600);
      };
      mapObj.on("moveend", schedule);
      mapObj.on("zoomend", schedule);
      const canvas = mapObj.getCanvas();
      canvas.addEventListener("mousemove", (e: MouseEvent) => {
        const tip = tipRef.current;
        if (!tip) return;
        const rect = canvas.getBoundingClientRect();
        const ll = mapObj.unproject([e.clientX - rect.left, e.clientY - rect.top]);
        const hit =
          fieldRef.current &&
          sampleAggregate(fieldRef.current, ll.lng, ll.lat, maskRef.current);
        if (!hit) {
          tip.style.display = "none";
          return;
        }
        tip.style.display = "block";
        tip.style.left = `${e.clientX - rect.left + 12}px`;
        tip.style.top = `${e.clientY - rect.top + 12}px`;
        if (hit.water) {
          tip.textContent = "vesi";
          return;
        }
        const lines: string[] = [
          `koondskoor ${Math.round(hit.score)} · ${hit.known} kihti` +
            (hit.spread >= 35 ? " · vastukäiv" : ""),
        ];
        const why = explainAggregateCell(
          builtRef.current,
          titlesRef.current,
          weightsRef.current,
          multipliersRef.current,
          ll.lng,
          ll.lat,
          3,
        );
        if (why) {
          if (why.strengths.length > 0) {
            lines.push(
              `+ ${why.strengths.map((s) => `${s.title} (${s.score})`).join(", ")}`,
            );
          }
          if (why.weaknesses.length > 0) {
            lines.push(
              `− ${why.weaknesses.map((w) => `${w.title} (${w.score})`).join(", ")}`,
            );
          }
        }
        tip.textContent = lines.join("\n");
      });
      canvas.addEventListener("mouseleave", () => {
        if (tipRef.current) tipRef.current.style.display = "none";
      });
    })();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      layerRef.current = null;
      mapRef.current = null;
      try {
        map?.remove();
      } catch {
        // Tear-down races a still-loading map: nothing to clean.
      }
    };
  }, []);

  const weightFor = (id: LayerId): number => effectiveWeight(id, weights, multipliers);
  const multiplierFor = (c: AggregateCategory): number =>
    multipliers[c] ?? DEFAULT_CATEGORY_MULTIPLIERS[c] ?? 1;
  const activeCount = feeds.filter((f) => weightFor(f.id) > 0).length;
  // Latest-state mirrors (#830): row callbacks stay referentially
  // stable (so memoised LayerRows skip unedited rows) while still
  // reading fresh values for the #825 stash toggles.
  const weightsRef = useRef(weights);
  weightsRef.current = weights;
  const multipliersRef = useRef(multipliers);
  multipliersRef.current = multipliers;
  const resetAll = () => {
    setWeights({ ...DEFAULT_WEIGHTS });
    setMultipliers({ ...DEFAULT_CATEGORY_MULTIPLIERS });
    setMode("average");
    setActivePreset(null);
    prevRef.current = { weights: {}, multipliers: {} };
    setExpanded({});
  };

  const selectPreset = useCallback((presetId: string, label: string) => {
    const applied = applyPreset(presetId);
    if (!applied) return;
    setWeights(applied.weights);
    setMultipliers(applied.multipliers);
    prevRef.current = { weights: {}, multipliers: {} };
    setActivePreset(label);
  }, []);

  const focusMap = useCallback((center: [number, number], zoom: number) => {
    mapRef.current?.flyTo({ center, zoom, duration: 500 });
  }, []);

  // Quick trial toggles (#825): uncheck stashes the nonzero value and
  // sets 0; re-check restores the stash (or the shipped default).
  // Stable callbacks (#830) for the memoised rows; current values come
  // from the mirrors above.
  const toggleLayer = useCallback((id: LayerId) => {
    const next = toggleFactor(
      weightsRef.current[id] ?? DEFAULT_WEIGHTS[id] ?? 1,
      prevRef.current.weights[id],
      DEFAULT_WEIGHTS[id] ?? 1,
    );
    if (next.stash !== undefined) prevRef.current.weights[id] = next.stash;
    setWeights((prev) => ({ ...prev, [id]: next.value }));
    setActivePreset(null);
  }, []);
  const toggleCategory = useCallback((c: AggregateCategory) => {
    const next = toggleFactor(
      multipliersRef.current[c] ?? DEFAULT_CATEGORY_MULTIPLIERS[c] ?? 1,
      prevRef.current.multipliers[c],
      DEFAULT_CATEGORY_MULTIPLIERS[c] ?? 1,
    );
    if (next.stash !== undefined)
      prevRef.current.multipliers[c] = next.stash;
    setMultipliers((prev) => ({ ...prev, [c]: next.value }));
    setActivePreset(null);
  }, []);
  const setLayerWeight = useCallback((id: LayerId, value: number) => {
    setWeights((prev) => ({ ...prev, [id]: value }));
    setActivePreset(null);
  }, []);
  const setCategoryMultiplier = useCallback((c: AggregateCategory, value: number) => {
    setMultipliers((prev) => ({ ...prev, [c]: value }));
    setActivePreset(null);
  }, []);
  const toggleExpand = (c: AggregateCategory) =>
    setExpanded((prev) => ({ ...prev, [c]: !prev[c] }));
  const feedsByCategory = useMemo(() => {
    const groups = new Map<AggregateCategory, LayerFeed[]>();
    for (const c of CATEGORIES) groups.set(c, []);
    for (const f of feeds) groups.get(LAYER_CATEGORY[f.id])?.push(f);
    return CATEGORIES.map((c) => ({
      category: c,
      feeds: (groups.get(c) ?? []).sort((a, b) => a.title.localeCompare(b.title, "et")),
    })).filter((g) => g.feeds.length > 0);
  }, [feeds]);

  return (
    <main style={{ padding: 16, maxWidth: 1100, margin: "0 auto" }}>
      <p>
        <Link href="/layers">← Tagasi ühe kihi vaatele</Link>
      </p>
      <h1>Kombineeritud vaade</h1>
      <p>
        Kõik andmetega kihid ühel kaardil: <strong style={{ color: "#16a34a" }}>roheline</strong>{" "}
        = kihid nõustuvad, et hea,{" "}
        <strong style={{ color: "#dc2626" }}>punane</strong> = nõustuvad, et halb,{" "}
        <strong style={{ color: "#d97706" }}>oranž</strong> = vastukäiv (~50/50). Tühi ala =
        andmed puuduvad (ei hinnata, ei peideta keskmise taha). Skaala
        kalibreerub nähtava ala järgi: roheline = parim nähtav koht,
        punane = halvim nähtav koht.{" "}
        <strong style={{ color: "#3b82f6" }}>Sinine</strong> = avavesi
        (meri/järv — skaalast väljas, hinnangut ei anta).
      </p>
      <p aria-live="polite">
        {building || feeds.length === 0
          ? `Laen kihte… ${loadedCount}/${totalCount}`
          : `${activeCount} kihti arvesse · ${excluded.length} andmeteta (välja jäetud) · ` +
            `ruudustik ${grid.cols}×${grid.rows}`}
      </p>
      <fieldset style={{ marginBottom: 12 }}>
        <legend>Profiilid</legend>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
          {AGGREGATE_PRESETS.map((preset) => {
            const isActive = activePreset === preset.label;
            return (
              <button
                key={preset.id}
                type="button"
                title={preset.description}
                aria-pressed={isActive}
                onClick={() => selectPreset(preset.id, preset.label)}
                style={{
                  padding: "4px 10px",
                  borderRadius: 4,
                  border: isActive ? "2px solid #16a34a" : "1px solid #cbd5e1",
                  background: isActive ? "#f0fdf4" : "#fff",
                  fontWeight: isActive ? 600 : 400,
                  cursor: "pointer",
                }}
              >
                {preset.label}
              </button>
            );
          })}
          {activePreset && (
            <span style={{ fontSize: 13, color: "#475569" }}>
              Aktiivne: {activePreset}
            </span>
          )}
        </div>
      </fieldset>
      <fieldset>
        <legend>Kombineerimisviis</legend>
        {COMBINE_MODES.map((m) => (
          <label key={m} style={{ display: "block", margin: "4px 0" }}>
            <input
              type="radio"
              name="combine-mode"
              checked={mode === m}
              onChange={() => setMode(m)}
            />{" "}
            {COMBINE_MODE_LABEL[m]}
          </label>
        ))}
      </fieldset>
      <div
        style={{
          display: "flex",
          flexWrap: "wrap",
          gap: 8,
          alignItems: "center",
          margin: "12px 0 8px",
        }}
      >
        <span style={{ fontSize: 13, color: "#475569" }}>Kiirvaade:</span>
        {FOCUS_PRESETS.map((fp) => (
          <button
            key={fp.label}
            type="button"
            onClick={() => focusMap(fp.center, fp.zoom)}
            style={{
              padding: "4px 10px",
              borderRadius: 4,
              border: "1px solid #cbd5e1",
              background: "#fff",
              cursor: "pointer",
            }}
          >
            {fp.label}
          </button>
        ))}
      </div>
      <div style={{ position: "relative" }}>
        <div ref={mapDiv} style={{ width: "100%", height: 520 }} />
        <div
          ref={tipRef}
          style={{
            display: "none",
            position: "absolute",
            pointerEvents: "none",
            background: "rgba(0,0,0,0.85)",
            color: "#fff",
            padding: "4px 8px",
            borderRadius: 4,
            fontSize: 12,
            lineHeight: 1.35,
            whiteSpace: "pre-line",
            maxWidth: 360,
          }}
        />
      </div>
      <h2 style={{ marginTop: 24 }}>Kategooriad ja kihid</h2>
      <p>
        Linnuke lülitab kiiresti sisse/välja (eelmine väärtus taastub).
        Kategooria lahti võttes näed selle kihte. Tegelik kaal = kihi
        kaal × kategooria kordaja. Muudatused rakenduvad kohe ja
        salvestuvad sellesse brauserisse.{" "}
        <button type="button" onClick={resetAll}>
          Lähtesta
        </button>{" "}
        <button
          type="button"
          onClick={() => {
            const open: Record<string, boolean> = {};
            for (const g of feedsByCategory) open[g.category] = true;
            setExpanded(open);
          }}
        >
          Laienda kõik
        </button>{" "}
        <button type="button" onClick={() => setExpanded({})}>
          Ahenda kõik
        </button>
      </p>
      <ul style={{ listStyle: "none", padding: 0 }}>
        {feedsByCategory.map((g) => {
          const open = !!expanded[g.category];
          const mult = multiplierFor(g.category);
          return (
            <li key={g.category} style={{ margin: "8px 0" }}>
              <input
                type="checkbox"
                checked={mult > 0}
                aria-label={`${CATEGORY_LABEL[g.category]} sees/väljas`}
                onChange={() => toggleCategory(g.category)}
              />{" "}
              <button
                type="button"
                aria-expanded={open}
                onClick={() => toggleExpand(g.category)}
                style={{
                  fontWeight: "bold",
                  background: "none",
                  border: "none",
                  padding: 0,
                  cursor: "pointer",
                  fontSize: "1em",
                }}
              >
                {open ? "▾" : "▸"} {CATEGORY_LABEL[g.category]} (×{mult} ·{" "}
                {g.feeds.length} kihti)
              </button>{" "}
              <input
                type="range"
                min={0}
                max={WEIGHT_MAX}
                step={WEIGHT_STEP}
                value={mult}
                aria-label={`${CATEGORY_LABEL[g.category]} kordaja`}
                onChange={(e) =>
                  setCategoryMultiplier(g.category, Number(e.target.value))
                }
              />
              {open && (
                <ul style={{ listStyle: "none", padding: "4px 0 4px 24px" }}>
                  {g.feeds.map((f) => {
                    const layerW = weights[f.id] ?? DEFAULT_WEIGHTS[f.id] ?? 1;
                    return (
                      <LayerRow
                        key={f.id}
                        id={f.id}
                        title={f.title}
                        checked={layerW > 0}
                        value={layerW}
                        effective={weightFor(f.id)}
                        onToggle={toggleLayer}
                        onWeight={setLayerWeight}
                      />
                    );
                  })}
                </ul>
              )}
            </li>
          );
        })}
      </ul>
      {excluded.length > 0 && (
        <details>
          <summary>Andmeteta kihid ({excluded.length}) — kaardil ei osale</summary>
          <p>{excluded.join(" · ")}</p>
        </details>
      )}
      <p>
        <Link href="/">← Tagasi avastuskaardile</Link>{" · "}
        <Link href="/listings">Kuulutused</Link>
      </p>
    </main>
  );
}
