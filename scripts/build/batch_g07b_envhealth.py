"""Group 7 environmental-health county masters, batch B (issue #141):
brownsoil (p189) / oiltank (p202) / agriland (p227).

Stdlib only. Offline, snapshot-only (NO network): all vectors come from
the local 2026-09-12 snapshot. Pure logic + snapshot readers live at
module top so unit tests stay hermetic; the full-county build runs only
via the documented rebuild command.

HONESTY (load-bearing): no soil-toxicity survey, no buried-tank
register and no PRIA spray map exist in the snapshot, so these are OSM
PROXIMITY proxies — titles, legends and sources say "proksi (hinnang)",
never mg/kg, tank counts or spray doses. Green = far/clean (hinnang),
red = near/exposed (hinnang). In-bbox absence of a mapped source IS the
clean evidence, so masters emit no in-bbox unknowns (100 = known-clean
where nothing mapped, never 255); out-of-coverage stays 255
server-side (cover mask).

Model (locked 2026-09-12 from snapshot probes — witness table in PR
#141):
* brownsoil (p189): nearest former-industrial site (landuse=
  brownfield, 24 areas, one-time PBF export below): clean =
  100*d/(d+500). Parcel-scale hazard, same half as the #140
  odor/industrial proximity layers.
* oiltank (p202): nearest mapped tank (man_made=storage_tank, 402
  areas + 24 points, one-time PBF export below): clean =
  100*d/(d+500). OSM does NOT distinguish buried vs above-ground
  tanks, so the whole mapped stock is the proxy (documented in the
  layer source string); content allowlists would fake precision about
  which yards hold legacy buried oil tanks. Tank nodes sitting on tank
  polygons merge in the 20 m dedupe (twin guard).
* agriland (p227): nearest active-agriculture footprint (landuse=
  farmland 1545 areas + farmyard 284 areas, one-time PBF export
  below): clean = 100*d/(d+800). Spray/dust drift carries further
  than parcel hazards, hence the destination-scale half (B1 healthcare
  scale). landuse=meadow (~1549 areas, mostly hay/pasture with low
  spray relevance) and landuse=orchard (18 features, negligible) are
  DELIBERATELY excluded — meadow would wash the county red without
  health meaning.

Deliberately NOT mapped (documented no-map, OTA PR #131 precedent):
p204 hazardous materials (no Seveso/hazard registry in the snapshot;
man_made=works is generic plant stock overlapping p61 industry and
industrial=chemical/oil/gas refines to ~8 areas — neither is
hazardous-specific) and p252 invasive plants (no invasive-species
survey; mapped trees/green would be meaningless). Their scorer dims
live in services/scoring/dims_group07b.py and stay NULL, never faked.

Computation: exact full-grid 8-connectivity Dijkstra from rasterized
source cells (no cutoff, no cliffs). Grid mirrors walk_raster (75 m
county, 57.29/110.57 scales).

NO metro masters (documented): a distance-decay proxy is smooth at the
75 m county step; 9.375 m cells would be fake precision. The window
route serves county everywhere (metro slot stays empty).

One-time PBF exports (snapshot dir input, NOT committed — same pattern
as batch_genv_exposure.py derived-aeroway.geojson):
  S=~/hf-data/2026-09-12/osm
  osmium tags-filter $S/harjumaa-260911.osm.pbf \\
      nwr/landuse=brownfield -o /tmp/g07b-soil.pbf --overwrite
  osmium export /tmp/g07b-soil.pbf -o $S/derived-soil.geojson --overwrite
  # 53 features: 24 brownfield areas, each as a MultiPolygon + its
  # closed-way LineString twin (2 named), plus 5 untagged member
  # objects (dropped by the reader).
  osmium tags-filter $S/harjumaa-260911.osm.pbf \\
      nwr/man_made=storage_tank -o /tmp/g07b-tanks.pbf --overwrite
  osmium export /tmp/g07b-tanks.pbf -o $S/derived-tanks.geojson --overwrite
  # 825 features: 402 tank areas + 24 points (fuel 110, oil 1, slurry
  # 23, manure 3, water 5, wheat/wastewater 1 each, untagged 258),
  # each area as a MultiPolygon + its closed-way LineString twin.
  osmium tags-filter $S/harjumaa-260911.osm.pbf \\
      nwr/landuse=farmland nwr/landuse=farmyard \\
      -o /tmp/g07b-agri.pbf --overwrite
  osmium export /tmp/g07b-agri.pbf -o $S/derived-agri.geojson --overwrite
  # ~3800 features: 1545 farmland + 284 farmyard areas, each as a
  # MultiPolygon + its closed-way LineString twin, plus untagged
  # member objects (dropped by the reader).

Rebuild (needs the snapshot dir, NOT committed — masters are gitignored):
  python3 scripts/build/batch_g07b_envhealth.py --layer all \\
      --snap ~/hf-data/2026-09-12 --outdir ~/hf-data/2026-09-12/osm \\
      --write-points --probe
  # single layer, small test bbox:
  python3 scripts/build/batch_g07b_envhealth.py --layer oiltank \\
      --snap ~/hf-data/2026-09-12 --outdir /tmp/g07b \\
      --bbox 24.6 59.35 24.9 59.5 --probe
Outputs per layer: <id>-walk-raster.json (combined wire, WalkRasterDoc
shape so cleanRaster accepts it); --write-points also writes
derived-<id>.json (thinned overlay/fallback points, {lon, lat}).
"""

import argparse
import array
import base64
import heapq
import json
import math
import os
import sys
import time

# ---------------------------------------------------------------------------
# Constants (mirrors walk_raster / batch_genv_exposure scales).
# ---------------------------------------------------------------------------

COUNTY_BBOX = [23.3, 58.4, 25.5, 59.65]
LON_KM = 57.29
LAT_KM = 110.57
STEP_M = 75.0
DEDUPE_M = 20.0  # node+area twin guard (mirrors scorer _count_cells_within_m)

# Calibration locked 2026-09-12 (see module docstring probes).
# NOTE: apps/web/lib/layers_group07b.ts G07B_CAL mirrors these numbers
# exactly — test_batch_g07b.py parses that file and fails on drift.
G07B_CAL = {
    "brownsoil": {"half_m": 500.0, "sigma": 0.5},
    "oiltank": {"half_m": 500.0, "sigma": 0.5},
    "agriland": {"half_m": 800.0, "sigma": 0.8},
}

LAYER_IDS = ("brownsoil", "oiltank", "agriland")

PROBE_POINTS = {  # lon, lat — calibration witnesses, also --probe output
    "Balti": (24.7369, 59.4405), "Viru": (24.7611, 59.4278),
    "Kadriorg": (24.7912, 59.4386), "Oismae": (24.655, 59.412),
    "Lasnamae": (24.82, 59.44), "Viimsi": (24.83, 59.51),
    "Nomme": (24.68, 59.375), "Paljassaare": (24.698, 59.466),
    "rural": (24.5, 59.2), "airport": (24.79659, 59.41646),
}


def hav_km(lon1, lat1, lon2, lat2):
    """Equirectangular km (same 57.29/110.57 constants as walk_graph)."""
    return math.hypot((lon2 - lon1) * LON_KM, (lat2 - lat1) * LAT_KM)


def quiet_from_half(d_m, half_m):
    """Distance (m) -> cleanliness 0..100: 0 on the source, 50 at half_m."""
    return 100.0 * d_m / (d_m + half_m) if d_m < float("inf") else 100.0


# ---------------------------------------------------------------------------
# Grid.
# ---------------------------------------------------------------------------

class Grid:
    """75 m county grid (mirrors walk_raster.Grid indexing)."""

    def __init__(self, bbox, step_m=STEP_M):
        self.bbox = list(bbox)
        self.step = step_m
        minlon, minlat, maxlon, maxlat = bbox
        self.cols = int(round((maxlon - minlon) * LON_KM * 1000 / step_m))
        self.rows = int(round((maxlat - minlat) * LAT_KM * 1000 / step_m))

    def cell_of(self, lon, lat):
        minlon, minlat, _, _ = self.bbox
        ix = int((lon - minlon) * LON_KM * 1000 / self.step)
        iy = int((lat - minlat) * LAT_KM * 1000 / self.step)
        if 0 <= ix < self.cols and 0 <= iy < self.rows:
            return iy * self.cols + ix
        return None

    def center_of(self, k):
        minlon, minlat, _, _ = self.bbox
        ix, iy = k % self.cols, k // self.cols
        return (minlon + (ix + 0.5) * self.step / 1000 / LON_KM,
                minlat + (iy + 0.5) * self.step / 1000 / LAT_KM)


# ---------------------------------------------------------------------------
# Snapshot readers (offline files only).
# ---------------------------------------------------------------------------

def _need(snap, *parts):
    p = os.path.join(snap, *parts)
    if not os.path.exists(p):
        raise SystemExit(
            "missing %s — run the one-time osmium exports in this "
            "module's docstring (snapshot-only, no network)" % p)
    return p


def _densify_line(coords, step_km=0.05):
    pts = []
    for i, (lon, lat) in enumerate(coords):
        pts.append((lon, lat))
        if i == 0:
            continue
        plon, plat = coords[i - 1]
        d = hav_km(plon, plat, lon, lat)
        if d > step_km:
            n = int(d / step_km)
            for k in range(1, n):
                t = k / n
                pts.append((plon + (lon - plon) * t, plat + (lat - plat) * t))
    return pts


def _is_closed(coords):
    return len(coords) > 1 and coords[0] == coords[-1]


def ring_scan_cells(grid, ring):
    """Cell ids whose centre falls strictly inside the ring (even-odd).

    Scanline over the ring's row span: row/ring crossings sorted, cells
    filled between pairs. Holes are not cut (conservative, documented).
    """
    lons = [p[0] for p in ring]
    lats = [p[1] for p in ring]
    minlon, minlat, _, _ = grid.bbox
    ix0 = max(0, int((min(lons) - minlon) * LON_KM * 1000 / grid.step))
    ix1 = min(grid.cols - 1, int((max(lons) - minlon) * LON_KM * 1000 / grid.step))
    iy0 = max(0, int((min(lats) - minlat) * LAT_KM * 1000 / grid.step))
    iy1 = min(grid.rows - 1, int((max(lats) - minlat) * LAT_KM * 1000 / grid.step))
    cells = set()
    n = len(ring)
    for iy in range(iy0, iy1 + 1):
        lat = minlat + (iy + 0.5) * grid.step / 1000 / LAT_KM
        xs = []
        for i in range(n):
            x1, y1 = ring[i]
            x2, y2 = ring[(i + 1) % n]
            if (y1 > lat) != (y2 > lat):
                xs.append(x1 + (lat - y1) / (y2 - y1) * (x2 - x1))
        xs.sort()
        for j in range(0, len(xs) - 1, 2):
            xa, xb = xs[j], xs[j + 1]
            # Cell centre strictly inside: first centre with clon > xa.
            ka = max(ix0, int(math.floor((xa - minlon) * LON_KM * 1000
                                         / grid.step - 0.5)) + 1)
            kb = min(ix1, int(math.ceil((xb - minlon) * LON_KM * 1000
                                        / grid.step - 0.5)) - 1)
            for ix in range(ka, kb + 1):
                cells.add(iy * grid.cols + ix)
    return cells


def cells_of_geoms(grid, rings, points, step_km=0.05):
    """Source cells: polygon interiors (scanline) + densified edges + points."""
    cells = set()
    for ring in rings:
        if len(ring) >= 4:
            cells.update(ring_scan_cells(grid, ring))
        closed = ring if _is_closed(ring) else list(ring) + [ring[0]]
        for lon, lat in _densify_line(closed, step_km=step_km):
            k = grid.cell_of(lon, lat)
            if k is not None:
                cells.add(k)
    for lon, lat in points:
        k = grid.cell_of(lon, lat)
        if k is not None:
            cells.add(k)
    return cells


def _read_derived_areas_geoms(snap, fname, keep, stats):
    """Shared derived-*.geojson reader (FeatureCollection from osmium).

    Keeps tagged Polygons/MultiPolygons (outer rings for scanline interior
    fill + <=50 m densified edge stamping), genuinely OPEN tagged
    LineStrings (densified) and tagged Points; drops closed-way
    LineString twins (same area re-emitted) and untagged member objects
    pulled in for relation completeness. `keep(props)` returns the
    stats key for a wanted feature, else None. Returns ([[(lon, lat)]],
    [(lon, lat)], stats).
    """
    with open(_need(snap, "osm", fname), encoding="utf-8") as f:
        d = json.load(f)
    feats = d["features"] if isinstance(d, dict) else d
    rings = []
    pts = []
    for feat in feats:
        if not isinstance(feat, dict):
            stats["untagged_dropped"] += 1
            continue
        props = feat.get("properties") or {}
        key = keep(props)
        if key is None:
            stats["untagged_dropped"] += 1
            continue
        geom = feat.get("geometry") or {}
        gtype = geom.get("type")
        coords = geom.get("coordinates")
        if not coords:
            stats["untagged_dropped"] += 1
            continue
        if gtype == "Point":
            pts.append((coords[0], coords[1]))
            stats[key] += 1
        elif gtype in ("Polygon", "MultiPolygon"):
            outer_rings = [coords[0]] if gtype == "Polygon" \
                else [poly[0] for poly in coords if poly and poly[0]]
            for ring in outer_rings:
                co = [(c[0], c[1]) for c in ring]
                if len(co) >= 4:
                    rings.append(co)
                pts.extend(co[:: max(1, len(co) // 50)])
            stats[key] += 1
        elif gtype == "LineString":
            co = [(c[0], c[1]) for c in coords]
            if _is_closed(co):
                stats["twins_dropped"] += 1  # closed-way area twin
                continue
            pts.extend(_densify_line(co))
            stats[key] += 1
        else:
            stats["untagged_dropped"] += 1
    return rings, pts, stats


def _read_derived_areas(snap, fname, keep, stats):
    """Backwards-compatible wrapper returning ([(lon, lat)], stats)."""
    _rings, pts, stats = _read_derived_areas_geoms(snap, fname, keep, stats)
    return pts, stats


def read_brownfield_geoms(snap):
    """Former-industrial outer rings + points (derived-soil.geojson)."""
    stats = {"areas": 0, "twins_dropped": 0, "untagged_dropped": 0}

    def keep(props):
        return "areas" if props.get("landuse") == "brownfield" else None

    return _read_derived_areas_geoms(snap, "derived-soil.geojson", keep, stats)


def read_brownfield_points(snap):
    """Former-industrial ring points (backwards-compatible wrapper)."""
    _rings, pts, stats = read_brownfield_geoms(snap)
    return pts, stats


def read_tank_geoms(snap):
    """Mapped-tank outer rings + points (derived-tanks.geojson)."""
    stats = {"tanks": 0, "twins_dropped": 0, "untagged_dropped": 0}

    def keep(props):
        return "tanks" if props.get("man_made") == "storage_tank" else None

    return _read_derived_areas_geoms(snap, "derived-tanks.geojson", keep, stats)


def read_tank_points(snap):
    """Mapped-tank source points (backwards-compatible wrapper)."""
    _rings, pts, stats = read_tank_geoms(snap)
    return pts, stats


def read_agri_geoms(snap):
    """Active-agriculture outer rings + points (derived-agri.geojson)."""
    stats = {"farmland": 0, "farmyard": 0, "twins_dropped": 0,
             "untagged_dropped": 0}

    def keep(props):
        landuse = props.get("landuse")
        if landuse == "farmland":
            return "farmland"
        if landuse == "farmyard":
            return "farmyard"
        return None

    return _read_derived_areas_geoms(snap, "derived-agri.geojson", keep, stats)


def read_agri_points(snap):
    """Active-agriculture ring points (backwards-compatible wrapper)."""
    _rings, pts, stats = read_agri_geoms(snap)
    return pts, stats


def dedupe_cells(points, cell_m=DEDUPE_M):
    """Merge node+area twins falling in the same ~cell_m cell."""
    cells = {}
    for lon, lat in points:
        k = (round(lon * LON_KM * 1000 / cell_m),
             round(lat * LAT_KM * 1000 / cell_m))
        if k not in cells:
            cells[k] = (lon, lat)
    return list(cells.values())


# ---------------------------------------------------------------------------
# Fields: exact grid Dijkstra.
# ---------------------------------------------------------------------------

def dijkstra_km(grid, source_cells):
    """Exact 8-connectivity distance (km) to the nearest source cell.

    No cutoff (sparse sources: no cliffs). Orthogonal step = cell km,
    diagonal = *sqrt(2); longitude scaled by LON_KM at cell latitude.
    Returns array('d') with +inf where unreachable (never in practice).
    """
    INF = float("inf")
    dist = array.array("d", [INF]) * (grid.cols * grid.rows)
    ortho = grid.step / 1000.0
    step_w = {1: ortho, 2: ortho * math.sqrt(2.0)}
    pq = []
    for k in source_cells:
        if 0 <= k < len(dist) and dist[k] > 0:
            dist[k] = 0.0
            heapq.heappush(pq, (0.0, k))
    cols, rows = grid.cols, grid.rows
    while pq:
        d, k = heapq.heappop(pq)
        if d > dist[k]:
            continue
        ix, iy = k % cols, k // cols
        for dx, dy in ((-1, 0), (1, 0), (0, -1), (0, 1),
                       (-1, -1), (-1, 1), (1, -1), (1, 1)):
            jx, jy = ix + dx, iy + dy
            if not (0 <= jx < cols and 0 <= jy < rows):
                continue
            nd = d + step_w[dx * dx + dy * dy]
            j = jy * cols + jx
            if nd < dist[j]:
                dist[j] = nd
                heapq.heappush(pq, (nd, j))
    return dist


def cells_of_points(grid, points):
    out = set()
    for lon, lat in points:
        k = grid.cell_of(lon, lat)
        if k is not None:
            out.add(k)
    return out


# ---------------------------------------------------------------------------
# Layer scores (high = clean; 0 = known-exposed, never 255).
# ---------------------------------------------------------------------------

def score_distance(d_km, half_m):
    """Nearest-source cleanliness 100*d/(d+half) for one distance field."""
    out = bytearray(len(d_km))
    for k in range(len(d_km)):
        d_m = d_km[k] * 1000.0
        out[k] = max(0, min(100, int(round(quiet_from_half(d_m, half_m)))))
    return out


# ---------------------------------------------------------------------------
# Wire output (WalkRasterDoc shape: cleanRaster-compatible) + orchestration.
# ---------------------------------------------------------------------------

def contract_of(layer):
    """(half, sigma) carried on the wire for the matchesContract hook."""
    cal = G07B_CAL[layer]
    return cal["half_m"], cal["sigma"]


def encode_wire(grid, values, layer):
    half, sigma = contract_of(layer)
    return {
        "cols": grid.cols, "rows": grid.rows,
        "bbox": {"minlon": grid.bbox[0], "minlat": grid.bbox[1],
                 "maxlon": grid.bbox[2], "maxlat": grid.bbox[3]},
        "step_m": grid.step, "half": half, "sigma": sigma,
        "per": 0, "cap": 0, "unknown": 255, "dtype": "uint8",
        "data": base64.b64encode(bytes(values)).decode("ascii"),
    }


def write_outputs(outdir, layer, grid, values, fmt):
    name = "%s-walk-raster" % layer
    if fmt == "split":
        with open(os.path.join(outdir, name + ".json"), "w",
                  encoding="utf-8") as f:
            doc = encode_wire(grid, values, layer)
            doc["data"] = "AA=="  # meta only; bytes live in the .u8 master
            json.dump(doc, f)
        with open(os.path.join(outdir, name + ".u8"), "wb") as f:
            f.write(bytes(values))
        print("wrote %s.json + .u8" % name, flush=True)
    else:
        with open(os.path.join(outdir, name + ".json"), "w",
                  encoding="utf-8") as f:
            json.dump(encode_wire(grid, values, layer), f)
        print("wrote %s.json" % name, flush=True)


def write_points(outdir, layer, points):
    """Thinned overlay/fallback points (loadSnapshotPoints reads these)."""
    pts = dedupe_cells(points)
    if len(pts) > 3000:  # stride-thin huge ring samples, keep spread
        stride = len(pts) / 3000
        pts = [pts[int(i * stride)] for i in range(3000)]
    doc = [{"lon": round(lon, 6), "lat": round(lat, 6)}
           for lon, lat in pts]
    with open(os.path.join(outdir, "derived-%s.json" % layer), "w",
              encoding="utf-8") as f:
        json.dump(doc, f)
    print("wrote derived-%s.json (%d pts)" % (layer, len(doc)), flush=True)
    return doc


def build_all(snap, grid):
    """Source geoms -> per-layer byte masters. Returns ({layer: bytes}, pts)."""
    t0 = time.time()
    print("brownsoil: reading derived-soil.geojson...", flush=True)
    soil_rings, soil_pts, soil_stats = read_brownfield_geoms(snap)
    print("brownsoil=%s rings=%d raw_pts=%d" % (
        soil_stats, len(soil_rings), len(soil_pts)), flush=True)
    print("oiltank: reading derived-tanks.geojson...", flush=True)
    tank_rings, tank_pts, tank_stats = read_tank_geoms(snap)
    print("oiltank=%s rings=%d raw_pts=%d" % (
        tank_stats, len(tank_rings), len(tank_pts)), flush=True)
    print("agriland: reading derived-agri.geojson...", flush=True)
    agri_rings, agri_pts, agri_stats = read_agri_geoms(snap)
    print("agriland=%s rings=%d raw_pts=%d" % (
        agri_stats, len(agri_rings), len(agri_pts)), flush=True)

    print("dijkstra: brownsoil...", flush=True)
    d_soil = dijkstra_km(grid, cells_of_geoms(grid, soil_rings, soil_pts))
    print("dijkstra: oiltank...", flush=True)
    d_tank = dijkstra_km(grid, cells_of_geoms(grid, tank_rings, tank_pts))
    print("dijkstra: agriland...", flush=True)
    d_agri = dijkstra_km(grid, cells_of_geoms(grid, agri_rings, agri_pts))
    print("fields ready (%.1fs)" % (time.time() - t0), flush=True)

    out = {}
    out["brownsoil"] = score_distance(
        d_soil, G07B_CAL["brownsoil"]["half_m"])
    out["oiltank"] = score_distance(
        d_tank, G07B_CAL["oiltank"]["half_m"])
    out["agriland"] = score_distance(
        d_agri, G07B_CAL["agriland"]["half_m"])
    return out, {"brownsoil": soil_pts, "oiltank": tank_pts,
                 "agriland": agri_pts}


def probe_scores(masters, grid):
    print("probe (high = clean):", flush=True)
    for name, (lon, lat) in PROBE_POINTS.items():
        k = grid.cell_of(lon, lat)
        if k is None:
            print("  %-11s outside grid" % name, flush=True)
            continue
        print("  %-11s %s" % (name, {l: masters[l][k] for l in LAYER_IDS}),
              flush=True)


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--layer", required=True,
                    choices=list(LAYER_IDS) + ["all"])
    ap.add_argument("--snap", required=True)
    ap.add_argument("--outdir", required=True)
    ap.add_argument("--format", choices=["combined", "split"],
                    default="combined")
    ap.add_argument("--step-m", type=float, default=STEP_M)
    ap.add_argument("--bbox", nargs=4, type=float, default=COUNTY_BBOX)
    ap.add_argument("--write-points", action="store_true",
                    help="also write derived-<layer>.json overlay points")
    ap.add_argument("--probe", action="store_true",
                    help="print sample-point scores after building")
    args = ap.parse_args(argv)
    os.makedirs(args.outdir, exist_ok=True)
    grid = Grid(args.bbox, args.step_m)
    print("grid: %d x %d @ %.2f m" % (grid.cols, grid.rows, grid.step),
          flush=True)
    layers = list(LAYER_IDS) if args.layer == "all" else [args.layer]
    masters, point_sets = build_all(args.snap, grid)
    for layer in layers:
        write_outputs(args.outdir, layer, grid, masters[layer], args.format)
        if args.write_points:
            write_points(args.outdir, layer, point_sets[layer])
        vals = masters[layer]
        print("%s: cells=%d zeros(known-exposed)=%d" %
              (layer, len(vals), sum(1 for v in vals if v == 0)), flush=True)
    if args.probe:
        probe_scores(masters, grid)


if __name__ == "__main__":
    main()
