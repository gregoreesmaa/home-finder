"""Tallinn GPS typical-delay sampler + table builder (issues #629/#667).

Cron step (`pull`): ONE polite gps.txt snapshot per invocation into a
timestamped cache file (the 60 s cadence guard lives in
fetch_gps_snapshot -- faster re-invocations are no-ops). Build step
(`build`): all cached snapshots -> vehicle-tracked segment speeds ->
corridor x hour typical/free-flow table -> delay/delay-corridors.json.

Corridor web (#667): every GTFS trip shape is a corridor (name
"short · headsign", road-following ribbon strips on the map); legacy
8 street corridors survive ONLY as the GTFS-less fallback (and the
hermetic-test default). Free-flow baseline per corridor = its
off-peak ("muu") median from the SAME samples (GTFS static carries
schedules, never speeds, so the vintage validates corridor service --
weekday stops nearby -- instead of pretending to supply speeds). No
school-holiday split (documented limitation); thin cells (<20
samples) stay NULL.

Sampler host (recorded decision, #629): scheduled GitHub workflow is
REJECTED (artefact round-trip for a 60 s+ cadence pull is the wrong
tool); production host = container cron sidecar (compose follow-up),
research pulls = maintainer machine. The committed automation surface
stays unchanged by this issue.

Usage:
  python3 scripts/build/batch_delay_sampler.py --pull --cache-dir /tmp/hf-delay
  python3 scripts/build/batch_delay_sampler.py --build --cache-dir /tmp/hf-delay \\
      --snap ~/hf-data/2026-09-17 [--vintage gtfs/tallinn-gtfs-2026-09-11.zip] \\
      [--thin-reason "night buses skip corridor X: muu baseline thin"]
"""

import argparse
import array
import glob
import json
import math
import os
import sys
import time
from typing import Dict

sys.path.insert(0, os.path.join(os.path.dirname(os.path.abspath(__file__)),
                                "..", "..", "services", "scoring"))
from dims_p4_gtfsstops import read_gtfs_tables  # noqa: E402
from dims_p4_typical_delay import (  # noqa: E402
    CORRIDORS,
    MAP_BANDS,
    TABLE_MIN_SAMPLES,
    TRACK_MAX_DT_S,
    TRACK_MAX_KMH,
    TRACK_MIN_DT_S,
    TRACK_MIN_KMH,
    WORST_BAND,
    _haversine_m,
    _median,
    build_corridor_index,
    corridor_midpoint,
    corridor_of,
    fetch_gps_snapshot,
    hour_band,
    load_shape_corridors,
    parse_gps_txt,
    strip_ribbon,
    table_to_pois,
    tallinn_hour,
)

SNAP_PREFIX = "gps-"
SNAP_SUFFIX = ".txt"


def _resolve_corridors(snap, vintage):
    """Shape web from the GTFS vintage, else legacy CORRIDORS (pure-ish).

    Missing/unreadable vintage keeps the legacy 8 (offline fallback,
    never a failed build): the web fills in once the vintage lands.
    """
    if snap and vintage:
        path = os.path.join(snap, vintage)
        if os.path.exists(path):
            try:
                shapes = load_shape_corridors(path)
            except Exception as exc:  # noqa: BLE001 -- corrupt zip, fall back
                print("WARNING: shape web unreadable (%s) -- legacy 8"
                      % exc, flush=True)
            else:
                if shapes:
                    print("corridor web: %d GTFS shapes" % len(shapes),
                          flush=True)
                    return shapes
    print("corridor web: legacy 8 (no GTFS vintage)", flush=True)
    return CORRIDORS


def pull(cache_dir):
    """One cron pull -> timestamped snapshot path (or cached no-op)."""
    os.makedirs(cache_dir, exist_ok=True)
    name = "%s%d%s" % (SNAP_PREFIX, int(time.time()), SNAP_SUFFIX)
    dest = fetch_gps_snapshot(cache_dir, name)
    print("pull -> %s" % dest, flush=True)
    return dest


def _cache_files(cache_dir, since_days=None):
    """Sorted [(stamp, path)] for cached snapshots, optionally windowed.

    When ``since_days`` is positive, keeps only snapshots within
    ``since_days`` days of the newest cached snapshot (anchored to the
    cache's own latest stamp rather than wall clock, so builds stay
    deterministic and survive brief upstream pull outages).
    """
    stamped = []
    for path in glob.glob(os.path.join(cache_dir,
                                       SNAP_PREFIX + "*" + SNAP_SUFFIX)):
        try:
            stamp = int(os.path.basename(path)[len(SNAP_PREFIX):-len(
                SNAP_SUFFIX)])
        except ValueError:
            stamp = int(os.path.getmtime(path))
        stamped.append((stamp, path))
    stamped.sort()
    if stamped and since_days is not None and since_days > 0:
        cutoff = stamped[-1][0] - since_days * 86400.0
        stamped = [(s, p) for s, p in stamped if s >= cutoff]
    return stamped


def _stream_buckets(cache_dir, index, since_days=None):
    """Stream cached snapshots -> (buckets, n_fixes, n_segments).

    Keeps only the previous fix per vehicle (~500 active buses) and
    compact float32 speed arrays per (corridor, hour_band) instead of
    materialising millions of fix/segment dicts in RAM (prevents OOM on
    1 GB Raspberry Pi poles as raw cache grows unboundedly).
    """
    prev = {}
    buckets = {}
    n_fixes = 0
    n_segments = 0
    for stamp, path in _cache_files(cache_dir, since_days=since_days):
        t1 = float(stamp)
        for rec in parse_gps_txt(path):
            if rec.get("vtype") not in (1, 2, 7):
                continue  # trams run on rails, not in jams
            n_fixes += 1
            v = rec.get("vehicle")
            if not v or not isinstance(v, str):
                continue
            la1, lo1 = rec["lat"], rec["lon"]
            if not (math.isfinite(la1) and math.isfinite(lo1)):
                continue
            p = prev.get(v)
            prev[v] = (t1, la1, lo1)
            if p is None:
                continue
            t0, la0, lo0 = p
            dt = t1 - t0
            if not (TRACK_MIN_DT_S <= dt <= TRACK_MAX_DT_S):
                continue
            dist = _haversine_m((la0, lo0), la1, lo1)
            kmh = dist / dt * 3.6
            if not (TRACK_MIN_KMH <= kmh <= TRACK_MAX_KMH):
                continue
            mlat, mlon = (la0 + la1) / 2.0, (lo0 + lo1) / 2.0
            corridor = corridor_of(mlat, mlon, index)
            if not corridor:
                continue
            hour = tallinn_hour((t0 + t1) / 2.0)
            key = (corridor, hour_band(hour))
            arr = buckets.get(key)
            if arr is None:
                arr = array.array("f")
                buckets[key] = arr
            arr.append(kmh)
            n_segments += 1
    return buckets, n_fixes, n_segments


def _gtfs_validation(snap, vintage, corridors):
    """Weekday bus stops near each corridor (service proof)."""
    out = {}
    if not snap or not vintage:
        return out
    path = os.path.join(snap, vintage)
    if not os.path.exists(path):
        print("WARNING: GTFS vintage missing %s -- validation skipped"
              % path, flush=True)
        return out
    gtfs = read_gtfs_tables(path)
    stops = []
    for row in gtfs.get("stops.txt", []):
        try:
            stops.append((float(row["stop_lat"]), float(row["stop_lon"]),
                          row.get("stop_id", "")))
        except (TypeError, ValueError, KeyError):
            continue
    # ONE join per stop (never corridors x stops: the 196-shape web
    # turns the naive nesting into 220k distance calls).
    counts: Dict[str, int] = {}
    for s in stops:
        name = corridor_of(s[0], s[1], corridors)
        if name:
            counts[name] = counts.get(name, 0) + 1
    for name, _poly, _bbox, _label in corridors:
        out[name] = {"weekday_stops_nearby": counts.get(name, 0)}
    return out


def _poly_bbox(poly):
    lons = [p[0] for p in poly]
    lats = [p[1] for p in poly]
    return [min(lons), min(lats), max(lons), max(lats)]


def build(cache_dir, snap, vintage=None, thin_reason=None, since_days=None):
    """Samples -> corridor x hour table + map sidecar.

    thin_reason is the operator-writable slot for the coverage
    block: pass --thin-reason on the CLI (documented reason only,
    e.g. night buses skip a corridor) and it lands verbatim in
    coverage.thin_reason. None = undocumented gap, investigate.
    since_days bounds the build window to the latest N days of cached
    snapshots (None = all cached snapshots).
    """
    corridors = _resolve_corridors(snap, vintage)
    # One prebuilt bbox index for the whole build: corridor_of scans
    # bboxes per query, and recomputing them per query stalled the
    # 196-shape web (~1 s/stop in validation).
    index = build_corridor_index(corridors)
    # Stream snapshots in chronological order with host-local Tallinn
    # hours (cron hosts run TZ=Europe/Tallinn).
    buckets, n_fixes, n_segments = _stream_buckets(
        cache_dir, index, since_days=since_days)
    medians = {k: _median(sorted(v)) for k, v in buckets.items()
               if len(v) >= TABLE_MIN_SAMPLES}
    baselines = {c: {"median": med, "n": len(buckets[(c, "muu")])}
                 for (c, band), med in medians.items() if band == "muu"}
    table = {}
    for (c, band), med in medians.items():
        if band == "muu" or c not in baselines or med <= 0:
            continue
        free_speed = baselines[c]["median"]
        table[(c, band)] = {
            "median_speed": med,
            "free_speed": free_speed,
            "factor": max(1.0, free_speed / med),
            "n": len(buckets[(c, band)]),
        }
    # #666 coverage: per-(corridor, band) tracked-segment counts ride
    # the sidecar (JSON-safe) so thin cells are auditable downstream.
    names = [name for name, _poly, _bbox, _label in index]
    cov_n = {(c, b): len(buckets.get((c, b), ()))
             for c in names for b in MAP_BANDS}
    cov_thin = sorted(k for k, v in cov_n.items() if v < TABLE_MIN_SAMPLES)
    coverage = {
        "n": [{"corridor": c, "hour_band": b, "n": cov_n[(c, b)]}
              for (c, b) in sorted(cov_n)],
        "thin": [{"corridor": c, "hour_band": b} for (c, b) in cov_thin],
        "thin_reason": thin_reason,
    }
    validation = _gtfs_validation(snap, vintage, index)
    by_corridor = {}
    for (c, band), cell in table.items():
        by_corridor.setdefault(c, {})[band] = cell
    areas = []
    for name, poly, _bbox, _label in index:
        mid = corridor_midpoint(name, index)
        cells = by_corridor.get(name, {})
        factors = {}
        ns = {}
        for band in MAP_BANDS:
            if band == "muu":
                base = baselines.get(name)
                # Off-peak IS the free-flow anchor: factor 1.0 where
                # measured (n >= 20), else NULL (never assumed).
                factors[band] = 1.0 if base else None
                ns[band] = base["n"] if base else 0
            else:
                cell = cells.get(band)
                factors[band] = cell["factor"] if cell else None
                ns[band] = cell["n"] if cell else 0
        peaks = [factors[band] for band in MAP_BANDS
                 if band != "muu" and factors[band] is not None]
        factors[WORST_BAND] = max(peaks) if peaks else None
        ns[WORST_BAND] = max([ns[band] for band in MAP_BANDS
                              if band != "muu"] or [0])
        ring = strip_ribbon(poly)
        areas.append({"corridor": name,
                      "factors": factors, "ns": ns,
                      "gtfs": validation.get(name, {}),
                      "rep": {"lon": mid[0], "lat": mid[1]} if mid else None,
                      "b": _poly_bbox(poly),
                      "r": [ring] if ring else []})
    doc = {"vintage": time.strftime("%Y-%m-%dT%H:%M:%S"),
           "cells": [{"corridor": c, "hour_band": band,
                      "factor": cell["factor"], "n": cell["n"]}
                     for (c, band), cell in sorted(table.items())],
           "coverage": coverage,
           "pois": table_to_pois(table, index),
           "areas": areas,
           "stats": {"fixes": n_fixes, "segments": n_segments,
                     "cells": len(table),
                     "corridors": len(corridors),
                     "attribution": ("Tallinna Linnavalitsus GPS "
                                     "(keyless gps.txt) + TLT GTFS "
                                     "vintage (schedules, validation)")}}
    out = os.path.join(snap, "delay", "delay-corridors.json")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    with open(out, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False)
    print("fixes=%d segments=%d cells=%d -> %s"
          % (n_fixes, n_segments, len(table), out), flush=True)
    return doc


def main(argv=None):
    ap = argparse.ArgumentParser()
    ap.add_argument("--pull", action="store_true")
    ap.add_argument("--build", action="store_true")
    ap.add_argument("--cache-dir", default="/tmp/hf-delay")
    ap.add_argument("--snap", default=None)
    ap.add_argument("--vintage", default=None)
    ap.add_argument("--thin-reason", default=None,
                    help="operator-stamped reason for thin coverage cells "
                         "(lands in coverage.thin_reason)")
    ap.add_argument("--since-days", type=float, default=None,
                    help="only include cached snapshots within N days of "
                         "the newest snapshot (bounds build RAM/CPU)")
    args = ap.parse_args(argv)
    if args.pull:
        pull(args.cache_dir)
    if args.build:
        if not args.snap:
            ap.error("--snap is required for --build")
        build(args.cache_dir, args.snap, args.vintage,
              thin_reason=args.thin_reason, since_days=args.since_days)
    if not args.pull and not args.build:
        ap.error("nothing to do: pass --pull and/or --build")
    return 0


if __name__ == "__main__":
    sys.exit(main())
