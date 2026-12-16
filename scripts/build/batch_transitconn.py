"""GTFS-based Transit Connectivity & Travel-Time county master.

Stdlib only. Offline, snapshot-only (NO network): reads the local
Peatus.ee / Tallinn GTFS static zip and computes a 75 m county raster
combining:
  1. Weekday daytime (07:00-20:00, 13 h) service frequency, route
     diversity, and multimodal bonus (freq_score, 0..100).
  2. Real scheduled GTFS travel time (reverse Dijkstra over median
     scheduled in-vehicle edges + <=300 m walk transfers + boarding
     wait) to 6 weighted Tallinn activity hubs (reach_score, 0..100).
  3. Geometric mean final score = round(sqrt(freq_score * reach_score)),
     clamped 0..100. Cells inside the GTFS coverage halo (>600 m from
     any active stop, <=1500 m from feed stops) score 0; cells outside
     the Tallinn GTFS extent stay 255 (unknown).

Outputs (WalkRasterDoc shape + derived stop points):
  <outdir>/transitconn-walk-raster.json  (half=40, sigma=0.4, uint8)
  <outdir>/derived-transitconn.json      (active stops with tags)

Rebuild:
  python3 scripts/build/batch_transitconn.py \\
      --gtfs ~/hf-data/2026-09-12/gtfs/tallinn-gtfs-2026-09-11.zip \\
      --outdir ~/hf-data/2026-09-12/osm --probe
"""

import argparse
import base64
import csv
import heapq
import json
import math
import os
import statistics
import sys
import time
import zipfile
from collections import defaultdict

# ---------------------------------------------------------------------------
# Constants & calibration contract
# ---------------------------------------------------------------------------

COUNTY_BBOX = [23.3, 58.4, 25.5, 59.65]
LON_KM = 57.29
LAT_KM = 110.57
STEP_M = 75.0

# Contract mirrored by apps/web/lib/layers_transitconn.ts
TRANSITCONN_CAL = {
    "half": 40.0,
    "sigma": 0.4,
}

DAY_START_MIN = 7 * 60.0   # 07:00
DAY_END_MIN = 20 * 60.0    # 20:00
WINDOW_HOURS = (DAY_END_MIN - DAY_START_MIN) / 60.0  # 13.0

WALK_SPEED_M_PER_MIN = 75.0        # 4.5 km/h
TRANSFER_MAX_M = 300.0
TRANSFER_BUFFER_MIN = 2.0
CELL_STOP_MAX_M = 600.0
DEST_SEED_MAX_M = 1000.0
COVERAGE_HALO_M = 1500.0
MIN_EDGE_MIN = 0.5
MAX_EDGE_MIN = 60.0
MAX_WAIT_MIN = 20.0
UNKNOWN_VAL = 255

# 6 weighted Tallinn activity hubs: (id, lon, lat, weight)
DESTINATIONS = (
    ("viru", 24.749, 59.437, 0.30),       # Vanalinn / Viru
    ("balti", 24.737, 59.440, 0.20),      # Balti jaam / Telliskivi
    ("ulemiste", 24.818, 59.417, 0.20),   # Ulemiste City / Lennujaam
    ("kristiine", 24.722, 59.423, 0.10),  # Kristiine / Tondi
    ("kadriorg", 24.791, 59.438, 0.10),   # Kadriorg / KUMU
    ("taltech", 24.671, 59.395, 0.10),    # TalTech / Mustamae
)

MODE_BONUS = {
    0: 0.0,
    1: 0.0,
    2: 10.0,
    3: 18.0,
    4: 24.0,
}

# Landmarks for --probe verification (actual Tallinn hub/edge coordinates)
LANDMARKS = (
    ("Viru", 24.7515, 59.4362),
    ("Tondi", 24.7323, 59.4110),
    ("Kristiine", 24.7220, 59.4270),
    ("Kalamaja", 24.7371, 59.4446),
    ("Nomme station", 24.6822, 59.3892),
    ("Oismae hub", 24.6388, 59.4125),
    ("Lasnamae Priisle", 24.8932, 59.4478),
    ("Kakumae", 24.5732, 59.4591),
    ("Pirita", 24.8327, 59.4667),
    ("Maardu", 25.0000, 59.4780),
)


# ---------------------------------------------------------------------------
# Geometry & Grid (mirrors walk_raster / batch_carfriction.py)
# ---------------------------------------------------------------------------

def dist_m(lon1, lat1, lon2, lat2):
    """Equirectangular distance in meters at Harjumaa latitude."""
    return math.hypot((lon2 - lon1) * LON_KM, (lat2 - lat1) * LAT_KM) * 1000.0


class Grid:
    """75 m county grid, row-major south-to-north (iy=0 at minlat)."""

    def __init__(self, bbox=COUNTY_BBOX, step_m=STEP_M):
        self.bbox = list(bbox)
        self.step = float(step_m)
        minlon, minlat, maxlon, maxlat = self.bbox
        self.cols = int(round((maxlon - minlon) * LON_KM * 1000.0 / self.step))
        self.rows = int(round((maxlat - minlat) * LAT_KM * 1000.0 / self.step))

    def cell_of(self, lon, lat):
        minlon, minlat, maxlon, maxlat = self.bbox
        if not (minlon <= lon <= maxlon and minlat <= lat <= maxlat):
            return None
        ix = int((lon - minlon) * LON_KM * 1000.0 / self.step)
        iy = int((lat - minlat) * LAT_KM * 1000.0 / self.step)
        ix = max(0, min(ix, self.cols - 1))
        iy = max(0, min(iy, self.rows - 1))
        return iy * self.cols + ix

    def center_of(self, k):
        minlon, minlat, _, _ = self.bbox
        ix = k % self.cols
        iy = k // self.cols
        return (
            minlon + (ix + 0.5) * self.step / 1000.0 / LON_KM,
            minlat + (iy + 0.5) * self.step / 1000.0 / LAT_KM,
        )


class SpatialIndex:
    """Uniform grid bucket index for fast radius queries in meters."""

    def __init__(self, cell_m=CELL_STOP_MAX_M):
        self.cell_m = float(cell_m)
        self.buckets = defaultdict(list)

    def _key(self, lon, lat):
        return (
            int(math.floor(lon * LON_KM * 1000.0 / self.cell_m)),
            int(math.floor(lat * LAT_KM * 1000.0 / self.cell_m)),
        )

    def add(self, lon, lat, item):
        self.buckets[self._key(lon, lat)].append((lon, lat, item))

    def query_radius(self, lon, lat, radius_m):
        """Yield (dist_m, item) for every indexed entry within radius_m."""
        r_cells = int(math.ceil(radius_m / self.cell_m))
        bx, by = self._key(lon, lat)
        for dy in range(-r_cells, r_cells + 1):
            for dx in range(-r_cells, r_cells + 1):
                bucket = self.buckets.get((bx + dx, by + dy))
                if not bucket:
                    continue
                for slon, slat, item in bucket:
                    d = dist_m(lon, lat, slon, slat)
                    if d <= radius_m:
                        yield d, item


# ---------------------------------------------------------------------------
# GTFS parsing
# ---------------------------------------------------------------------------

def route_type_to_mode(route_type):
    """Map standard + extended GTFS route_type codes to canonical modes."""
    try:
        code = int(str(route_type).strip())
    except (TypeError, ValueError):
        return "bus"
    if code == 0 or 900 <= code <= 999:
        return "tram"
    if code == 2 or 100 <= code <= 199:
        return "rail"
    if code == 11 or 800 <= code <= 899:
        return "trolleybus"
    if code == 3 or 700 <= code <= 799:
        return "bus"
    return "bus"


def parse_gtfs_time_min(value):
    """Parse GTFS HH:MM:SS (supports >=24:00:00) to minutes, or None."""
    if not value:
        return None
    parts = value.strip().split(":")
    if len(parts) != 3:
        return None
    try:
        h = int(parts[0])
        m = int(parts[1])
        s = int(parts[2])
    except ValueError:
        return None
    return h * 60.0 + m + s / 60.0


def select_weekday_services(calendar_rows, ref_date=None):
    """Return active Mon-Fri service_ids from calendar.txt rows.

    Filters to rows running Mon-Fri (or fallback Tue-Thu if none run all
    five weekdays). When start_date/end_date are present and ref_date is
    given (or inferred from the most-covered start_date), keeps only rows
    active on that date so overlapping seasonal schedules are not double-
    counted.
    """
    mon_fri = [
        r for r in calendar_rows
        if all(r.get(d) == "1" for d in
               ("monday", "tuesday", "wednesday", "thursday", "friday"))
    ]
    if not mon_fri:
        mon_fri = [
            r for r in calendar_rows
            if any(r.get(d) == "1" for d in ("tuesday", "wednesday", "thursday"))
        ]
    if not mon_fri:
        return {r["service_id"] for r in calendar_rows if r.get("service_id")}

    dated = [r for r in mon_fri if r.get("start_date") and r.get("end_date")]
    if not dated:
        return {r["service_id"] for r in mon_fri}

    if ref_date is None:
        # Pick the start_date that covers the largest number of weekday rows.
        candidates = sorted({r["start_date"] for r in dated})
        best_date = max(
            candidates,
            key=lambda d: (
                sum(1 for r in dated if r["start_date"] <= d <= r["end_date"]),
                d,
            ),
        )
        ref_date = best_date

    active = {
        r["service_id"] for r in dated
        if r["start_date"] <= ref_date <= r["end_date"]
    }
    return active or {r["service_id"] for r in mon_fri}


def read_gtfs_tables(zip_path):
    """Read required GTFS CSV tables from a local zip archive."""
    tables = {}
    with zipfile.ZipFile(zip_path) as zf:
        for name in ("calendar.txt", "routes.txt", "stops.txt",
                     "trips.txt", "stop_times.txt"):
            with zf.open(name) as fh:
                text = fh.read().decode("utf-8-sig")
                tables[name] = list(csv.DictReader(text.splitlines()))
    return tables


def parse_gtfs_network(tables, ref_date=None):
    """Extract weekday daytime stop metrics and directed transit edges.

    Returns:
      stops: dict[stop_id, dict] with lon, lat, name, dep_h, routes,
             modes, route_dep_h, wait_min
      transit_edges: dict[u, list[(v, median_min)]]
    """
    weekday_sids = select_weekday_services(tables["calendar.txt"], ref_date)

    route_mode = {}
    for r in tables["routes.txt"]:
        rid = r.get("route_id")
        if rid:
            route_mode[rid] = route_type_to_mode(r.get("route_type"))

    trip_route = {}
    for t in tables["trips.txt"]:
        if t.get("service_id") in weekday_sids:
            tid = t.get("trip_id")
            rid = t.get("route_id")
            if tid and rid:
                trip_route[tid] = rid

    raw_stops = {}
    for s in tables["stops.txt"]:
        sid = s.get("stop_id")
        if not sid:
            continue
        try:
            lon = float(s["stop_lon"])
            lat = float(s["stop_lat"])
        except (KeyError, TypeError, ValueError):
            continue
        raw_stops[sid] = {
            "stop_id": sid,
            "name": s.get("stop_name", ""),
            "lon": lon,
            "lat": lat,
        }

    # Group daytime stop_times by trip_id so we can extract consecutive edges.
    trip_stops = defaultdict(list)
    stop_dep_cnt = defaultdict(int)
    stop_route_cnt = defaultdict(lambda: defaultdict(int))
    stop_modes = defaultdict(set)

    for row in tables["stop_times.txt"]:
        tid = row.get("trip_id")
        rid = trip_route.get(tid)
        if rid is None:
            continue
        sid = row.get("stop_id")
        if sid not in raw_stops:
            continue
        dep = parse_gtfs_time_min(row.get("departure_time") or row.get("arrival_time"))
        arr = parse_gtfs_time_min(row.get("arrival_time") or row.get("departure_time"))
        if dep is None or arr is None:
            continue
        try:
            seq = int(row.get("stop_sequence", 0))
        except ValueError:
            seq = 0

        if DAY_START_MIN <= dep < DAY_END_MIN:
            stop_dep_cnt[sid] += 1
            stop_route_cnt[sid][rid] += 1
            stop_modes[sid].add(route_mode.get(rid, "bus"))

        # Keep stop_times that could participate in daytime segments
        if (DAY_START_MIN - 60.0) <= arr <= (DAY_END_MIN + 60.0):
            trip_stops[tid].append((seq, sid, arr, dep))

    # Median scheduled in-vehicle minutes per (u, v, route_id), then min across routes.
    edge_samples = defaultdict(list)
    for tid, seq_list in trip_stops.items():
        if len(seq_list) < 2:
            continue
        seq_list.sort(key=lambda x: x[0])
        rid = trip_route[tid]
        for i in range(len(seq_list) - 1):
            _, u, _, dep_u = seq_list[i]
            _, v, arr_v, _ = seq_list[i + 1]
            if u == v:
                continue
            if not (DAY_START_MIN <= dep_u < DAY_END_MIN):
                continue
            dt = arr_v - dep_u
            if 0.0 <= dt <= MAX_EDGE_MIN:
                edge_samples[(u, v, rid)].append(max(MIN_EDGE_MIN, dt))

    best_uv = {}
    for (u, v, _rid), dts in edge_samples.items():
        med = statistics.median(dts)
        prev = best_uv.get((u, v))
        if prev is None or med < prev:
            best_uv[(u, v)] = med

    transit_edges = defaultdict(list)
    for (u, v), w in best_uv.items():
        transit_edges[u].append((v, w))

    stops = {}
    for sid, info in raw_stops.items():
        dep_cnt = stop_dep_cnt.get(sid, 0)
        if dep_cnt <= 0:
            continue
        dep_h = dep_cnt / WINDOW_HOURS
        rcnts = stop_route_cnt[sid]
        route_dep_h = {r: c / WINDOW_HOURS for r, c in rcnts.items()}
        # Expected boarding wait: 30 / max(0.5, dep_h), capped at 20 min.
        wait_min = min(MAX_WAIT_MIN, 30.0 / max(0.5, dep_h))
        stops[sid] = {
            "stop_id": sid,
            "name": info["name"],
            "lon": info["lon"],
            "lat": info["lat"],
            "dep_h": dep_h,
            "routes": frozenset(rcnts.keys()),
            "modes": frozenset(stop_modes[sid]),
            "route_dep_h": route_dep_h,
            "wait_min": wait_min,
        }

    return stops, transit_edges


# ---------------------------------------------------------------------------
# Travel-time graph & Reverse Dijkstra
# ---------------------------------------------------------------------------

def build_reverse_graph(stops, transit_edges):
    """Build reversed adjacency list (v -> [(u, cost_min)]) with walk transfers.

    Forward edge u -> v has cost:
      - Transit edge: median scheduled in-vehicle minutes.
      - Walk transfer (<=300 m, u != v): dist_m / 75.0 + 2.0 min buffer.
    In the reversed graph we store v -> (u, cost) so Dijkstra from each
    destination yields minimum travel time from every stop to that dest.
    """
    rev = defaultdict(list)

    for u, nbrs in transit_edges.items():
        if u not in stops:
            continue
        for v, w in nbrs:
            if v in stops:
                rev[v].append((u, w))

    idx = SpatialIndex(cell_m=TRANSFER_MAX_M)
    for sid, s in stops.items():
        idx.add(s["lon"], s["lat"], sid)

    for sid, s in stops.items():
        lon, lat = s["lon"], s["lat"]
        for d, other in idx.query_radius(lon, lat, TRANSFER_MAX_M):
            if other == sid:
                continue
            walk_min = d / WALK_SPEED_M_PER_MIN + TRANSFER_BUFFER_MIN
            rev[other].append((sid, walk_min))

    return rev


def reverse_dijkstra(rev_graph, stops, dest_lon, dest_lat,
                     seed_max_m=DEST_SEED_MAX_M):
    """Compute min travel time (min) from every reachable stop to destination."""
    dist = {}
    heap = []
    for sid, s in stops.items():
        d = dist_m(s["lon"], s["lat"], dest_lon, dest_lat)
        if d <= seed_max_m:
            t = d / WALK_SPEED_M_PER_MIN
            dist[sid] = t
            heapq.heappush(heap, (t, sid))

    while heap:
        cur_t, node = heapq.heappop(heap)
        if cur_t > dist.get(node, math.inf):
            continue
        for prev_node, edge_t in rev_graph.get(node, ()):
            nt = cur_t + edge_t
            if nt < dist.get(prev_node, math.inf):
                dist[prev_node] = nt
                heapq.heappush(heap, (nt, prev_node))

    return dist


def compute_destination_times(stops, transit_edges, destinations=DESTINATIONS):
    """Run reverse Dijkstra for every weighted destination."""
    rev = build_reverse_graph(stops, transit_edges)
    return {
        dest_id: reverse_dijkstra(rev, stops, dlon, dlat)
        for dest_id, dlon, dlat, _w in destinations
    }


# ---------------------------------------------------------------------------
# Scoring functions (pure, unit-testable)
# ---------------------------------------------------------------------------

def score_frequency(dir_dep_h, distinct_routes, distinct_modes):
    """Frequency + route diversity + multimodal bonus (0..100)."""
    if dir_dep_h <= 0.0:
        return 0.0
    freq_part = 100.0 * (dir_dep_h / (dir_dep_h + 18.0))
    route_part = min(20.0, distinct_routes * 2.5)
    mode_part = MODE_BONUS.get(min(4, distinct_modes), 24.0)
    return min(100.0, freq_part + route_part + mode_part)


def score_reach(avg_min):
    """Smooth decay mapping weighted avg travel minutes to 0..100."""
    if avg_min <= 0.0:
        return 100.0
    return 100.0 / (1.0 + (avg_min / 26.0) ** 2.6)


def combine_scores(freq_score, reach_score):
    """Geometric mean of frequency and reachability scores, clamped 0..100."""
    if freq_score <= 0.0 or reach_score <= 0.0:
        return 0
    return max(0, min(100, int(round(math.sqrt(freq_score * reach_score)))))


def evaluate_point(lon, lat, nearby_stops, dest_times,
                   destinations=DESTINATIONS):
    """Evaluate (score, freq_score, reach_score, avg_min, dir_dep_h, n_routes, modes)
    for a point given its nearby stops [(dist_m, stop_dict)].
    """
    if not nearby_stops:
        # Direct walk only; freq_score = 0 -> combined score = 0
        avg_min = sum(
            w * (dist_m(lon, lat, dlon, dlat) / WALK_SPEED_M_PER_MIN)
            for _did, dlon, dlat, w in destinations
        )
        return 0, 0.0, score_reach(avg_min), avg_min, 0.0, 0, frozenset()

    weighted_dep_h = 0.0
    routes = set()
    modes = set()
    for d, s in nearby_stops:
        w = max(0.0, 1.0 - d / CELL_STOP_MAX_M)
        weighted_dep_h += w * s["dep_h"]
        routes.update(s["routes"])
        modes.update(s["modes"])

    # Divide by 2 so opposite-direction platforms within 600 m give
    # realistic directional departures/hour.
    dir_dep_h = weighted_dep_h / 2.0
    f_score = score_frequency(dir_dep_h, len(routes), len(modes))

    avg_min = 0.0
    for did, dlon, dlat, w in destinations:
        best = dist_m(lon, lat, dlon, dlat) / WALK_SPEED_M_PER_MIN
        dmap = dest_times.get(did, {})
        for d, s in nearby_stops:
            st = dmap.get(s["stop_id"])
            if st is None:
                continue
            cand = d / WALK_SPEED_M_PER_MIN + s["wait_min"] + st
            if cand < best:
                best = cand
        avg_min += w * best

    r_score = score_reach(avg_min)
    final = combine_scores(f_score, r_score)
    return final, f_score, r_score, avg_min, dir_dep_h, len(routes), frozenset(modes)


# ---------------------------------------------------------------------------
# Grid rasterization & derived points
# ---------------------------------------------------------------------------

def build_raster_and_points(grid, stops, dest_times, destinations=DESTINATIONS):
    """Score every cell inside the GTFS coverage halo; leave outside as 255."""
    values = bytearray([UNKNOWN_VAL] * (grid.cols * grid.rows))
    if not stops:
        return values, []

    stop_index = SpatialIndex(cell_m=CELL_STOP_MAX_M)
    halo_index = SpatialIndex(cell_m=COVERAGE_HALO_M)
    min_slon = math.inf
    max_slon = -math.inf
    min_slat = math.inf
    max_slat = -math.inf

    for s in stops.values():
        lon, lat = s["lon"], s["lat"]
        stop_index.add(lon, lat, s)
        halo_index.add(lon, lat, s)
        if lon < min_slon:
            min_slon = lon
        if lon > max_slon:
            max_slon = lon
        if lat < min_slat:
            min_slat = lat
        if lat > max_slat:
            max_slat = lat

    pad_lon = COVERAGE_HALO_M / (LON_KM * 1000.0)
    pad_lat = COVERAGE_HALO_M / (LAT_KM * 1000.0)
    minlon, minlat, _, _ = grid.bbox
    ix_lo = max(0, int((min_slon - pad_lon - minlon) * LON_KM * 1000.0 / grid.step))
    ix_hi = min(grid.cols - 1,
                int((max_slon + pad_lon - minlon) * LON_KM * 1000.0 / grid.step))
    iy_lo = max(0, int((min_slat - pad_lat - minlat) * LAT_KM * 1000.0 / grid.step))
    iy_hi = min(grid.rows - 1,
                int((max_slat + pad_lat - minlat) * LAT_KM * 1000.0 / grid.step))

    step_lon = grid.step / (1000.0 * LON_KM)
    step_lat = grid.step / (1000.0 * LAT_KM)

    for iy in range(iy_lo, iy_hi + 1):
        clat = minlat + (iy + 0.5) * step_lat
        row_off = iy * grid.cols
        for ix in range(ix_lo, ix_hi + 1):
            clon = minlon + (ix + 0.5) * step_lon
            nearby = list(stop_index.query_radius(clon, clat, CELL_STOP_MAX_M))
            if nearby:
                score, *_ = evaluate_point(clon, clat, nearby, dest_times,
                                           destinations)
                values[row_off + ix] = score
            else:
                # Inside GTFS coverage halo -> honest 0; outside -> 255 unknown
                in_halo = any(
                    True for _ in halo_index.query_radius(clon, clat,
                                                          COVERAGE_HALO_M)
                )
                if in_halo:
                    values[row_off + ix] = 0

    # Build derived stop points with rich tags
    derived = []
    for sid in sorted(stops.keys()):
        s = stops[sid]
        lon, lat = s["lon"], s["lat"]
        nearby = list(stop_index.query_radius(lon, lat, CELL_STOP_MAX_M))
        score, _fs, _rs, avg_min, _dh, _nr, _ms = evaluate_point(
            lon, lat, nearby, dest_times, destinations
        )
        derived.append({
            "lon": round(lon, 6),
            "lat": round(lat, 6),
            "tags": {
                "name": s["name"],
                "dep_h": round(s["dep_h"], 1),
                "routes": len(s["routes"]),
                "modes": ",".join(sorted(s["modes"])),
                "avg_min": round(avg_min, 1),
                "score": score,
            },
        })

    return values, derived


def encode_wire(grid, values):
    """Encode WalkRasterDoc JSON dict matching cleanRaster / layers contract."""
    return {
        "cols": grid.cols,
        "rows": grid.rows,
        "bbox": {
            "minlon": grid.bbox[0],
            "minlat": grid.bbox[1],
            "maxlon": grid.bbox[2],
            "maxlat": grid.bbox[3],
        },
        "step_m": grid.step,
        "half": TRANSITCONN_CAL["half"],
        "sigma": TRANSITCONN_CAL["sigma"],
        "per": 0,
        "cap": 0,
        "unknown": UNKNOWN_VAL,
        "dtype": "uint8",
        "data": base64.b64encode(bytes(values)).decode("ascii"),
    }


def write_outputs(outdir, grid, values, derived):
    """Write transitconn-walk-raster.json and derived-transitconn.json."""
    os.makedirs(outdir, exist_ok=True)
    raster_path = os.path.join(outdir, "transitconn-walk-raster.json")
    with open(raster_path, "w", encoding="utf-8") as f:
        json.dump(encode_wire(grid, values), f)
    derived_path = os.path.join(outdir, "derived-transitconn.json")
    with open(derived_path, "w", encoding="utf-8") as f:
        json.dump(derived, f, ensure_ascii=False)
    return raster_path, derived_path


# ---------------------------------------------------------------------------
# CLI & probe
# ---------------------------------------------------------------------------

def probe_landmarks(grid, values, stops, dest_times):
    """Print detailed landmark scores from both raster and direct eval."""
    stop_index = SpatialIndex(cell_m=CELL_STOP_MAX_M)
    for s in stops.values():
        stop_index.add(s["lon"], s["lat"], s)

    print("Landmark scores (raster | freq / reach / avg_min / dir_dep_h / routes / modes):")
    for name, lon, lat in LANDMARKS:
        cell = grid.cell_of(lon, lat)
        rval = values[cell] if cell is not None else UNKNOWN_VAL
        nearby = list(stop_index.query_radius(lon, lat, CELL_STOP_MAX_M))
        score, fs, rs, avg_m, dh, nr, modes = evaluate_point(
            lon, lat, nearby, dest_times
        )
        rstr = "255 (unknown)" if rval == UNKNOWN_VAL else f"{rval:3d}"
        mstr = ",".join(sorted(modes)) if modes else "-"
        print(
            f"  {name:18s}: raster={rstr:13s} | eval={score:3d} "
            f"(freq={fs:5.1f}, reach={rs:5.1f}, avg={avg_m:5.1f}m, "
            f"dep_h={dh:5.1f}, routes={nr:2d}, modes={mstr})"
        )


def main(argv=None):
    ap = argparse.ArgumentParser(
        description="Build GTFS Transit Connectivity & Travel-Time raster."
    )
    ap.add_argument(
        "--gtfs",
        default=os.path.expanduser(
            "~/hf-data/2026-09-12/gtfs/tallinn-gtfs-2026-09-11.zip"
        ),
        help="Path to local GTFS static zip",
    )
    ap.add_argument(
        "--outdir",
        default=os.path.expanduser("~/hf-data/2026-09-12/osm"),
        help="Output directory for raster + derived JSON",
    )
    ap.add_argument(
        "--ref-date",
        default=None,
        help="Optional YYYYMMDD weekday reference date for calendar.txt",
    )
    ap.add_argument(
        "--probe",
        action="store_true",
        help="Print landmark probe table after building",
    )
    args = ap.parse_args(argv)

    t0 = time.time()
    tables = read_gtfs_tables(args.gtfs)
    stops, transit_edges = parse_gtfs_network(tables, ref_date=args.ref_date)
    t1 = time.time()
    print(
        f"parsed GTFS: {len(stops)} active weekday stops, "
        f"{sum(len(v) for v in transit_edges.values())} directed edges "
        f"({t1 - t0:.2f}s)",
        flush=True,
    )

    dest_times = compute_destination_times(stops, transit_edges)
    t2 = time.time()
    print(f"reverse Dijkstra x{len(DESTINATIONS)} done ({t2 - t1:.2f}s)",
          flush=True)

    grid = Grid(COUNTY_BBOX, STEP_M)
    values, derived = build_raster_and_points(grid, stops, dest_times)
    t3 = time.time()
    known = sum(1 for b in values if b != UNKNOWN_VAL)
    nonzero = sum(1 for b in values if 0 < b != UNKNOWN_VAL)
    print(
        f"raster {grid.cols}x{grid.rows}: known={known} nonzero={nonzero} "
        f"derived={len(derived)} ({t3 - t2:.2f}s)",
        flush=True,
    )

    raster_path, derived_path = write_outputs(args.outdir, grid, values, derived)
    print(f"wrote {raster_path} + {derived_path} (total {time.time() - t0:.2f}s)",
          flush=True)

    if args.probe:
        probe_landmarks(grid, values, stops, dest_times)


if __name__ == "__main__":
    main()
