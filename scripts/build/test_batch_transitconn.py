"""Hermetic unit tests for scripts/build/batch_transitconn.py."""

import base64
import json
import math
import os
import sys

import pytest

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import batch_transitconn as bt


# ---------------------------------------------------------------------------
# Helpers: tiny synthetic GTFS tables
# ---------------------------------------------------------------------------

def _synthetic_gtfs():
    """3-stop east-west corridor + 1 nearby transfer stop + 1 weekend-only stop.

    S_HUB (24.749, 59.437): right at Viru dest, tram T1 + bus B1 every 6 min.
    S_MID (24.780, 59.437): 5 min east of S_HUB on B1, plus walk transfer
        (150 m) to S_XFER which connects north to S_EDGE.
    S_XFER (24.780, 59.43835): ~150 m north of S_MID, served by slow bus B2
        (every 30 min = 2 dep/h) to S_EDGE.
    S_EDGE (24.850, 59.43835): 20 min east of S_XFER on B2 only (2 dep/h).
    S_WKND (24.700, 59.437): weekend-only service, must be excluded.
    """
    calendar = [
        {"service_id": "WK", "monday": "1", "tuesday": "1", "wednesday": "1",
         "thursday": "1", "friday": "1", "saturday": "0", "sunday": "0",
         "start_date": "20260901", "end_date": "20270901"},
        {"service_id": "SAT", "monday": "0", "tuesday": "0", "wednesday": "0",
         "thursday": "0", "friday": "0", "saturday": "1", "sunday": "0",
         "start_date": "20260901", "end_date": "20270901"},
    ]
    routes = [
        {"route_id": "T1", "route_type": "900"},
        {"route_id": "B1", "route_type": "3"},
        {"route_id": "B2", "route_type": "3"},
        {"route_id": "BW", "route_type": "3"},
    ]
    stops = [
        {"stop_id": "S_HUB", "stop_name": "Hub", "stop_lon": "24.7490", "stop_lat": "59.4370"},
        {"stop_id": "S_MID", "stop_name": "Mid", "stop_lon": "24.7800", "stop_lat": "59.4370"},
        {"stop_id": "S_XFER", "stop_name": "Xfer", "stop_lon": "24.7800", "stop_lat": "59.43835"},
        {"stop_id": "S_EDGE", "stop_name": "Edge", "stop_lon": "24.8500", "stop_lat": "59.43835"},
        {"stop_id": "S_WKND", "stop_name": "Wknd", "stop_lon": "24.7000", "stop_lat": "59.4370"},
    ]
    trips = []
    stop_times = []

    def _fmt(total_min):
        h = int(total_min // 60)
        m = int(total_min % 60)
        return f"{h:02d}:{m:02d}:00"

    # B1: every 10 min 07:00..19:50 both directions (S_HUB <-> S_MID, 5 min)
    tid = 0
    for t in range(7 * 60, 20 * 60, 10):
        tid += 1
        trips.append({"trip_id": f"b1f_{tid}", "route_id": "B1", "service_id": "WK"})
        stop_times.append({"trip_id": f"b1f_{tid}", "stop_id": "S_HUB",
                           "stop_sequence": "1", "arrival_time": _fmt(t), "departure_time": _fmt(t)})
        stop_times.append({"trip_id": f"b1f_{tid}", "stop_id": "S_MID",
                           "stop_sequence": "2", "arrival_time": _fmt(t + 5), "departure_time": _fmt(t + 5)})
        tid += 1
        trips.append({"trip_id": f"b1r_{tid}", "route_id": "B1", "service_id": "WK"})
        stop_times.append({"trip_id": f"b1r_{tid}", "stop_id": "S_MID",
                           "stop_sequence": "1", "arrival_time": _fmt(t), "departure_time": _fmt(t)})
        stop_times.append({"trip_id": f"b1r_{tid}", "stop_id": "S_HUB",
                           "stop_sequence": "2", "arrival_time": _fmt(t + 5), "departure_time": _fmt(t + 5)})

    # T1: tram every 10 min at S_HUB <-> S_MID (4 min)
    for t in range(7 * 60, 20 * 60, 10):
        tid += 1
        trips.append({"trip_id": f"t1_{tid}", "route_id": "T1", "service_id": "WK"})
        stop_times.append({"trip_id": f"t1_{tid}", "stop_id": "S_MID",
                           "stop_sequence": "1", "arrival_time": _fmt(t), "departure_time": _fmt(t)})
        stop_times.append({"trip_id": f"t1_{tid}", "stop_id": "S_HUB",
                           "stop_sequence": "2", "arrival_time": _fmt(t + 4), "departure_time": _fmt(t + 4)})

    # B2: slow bus every 30 min (2 dep/h) S_EDGE -> S_XFER (20 min)
    for t in range(7 * 60, 20 * 60, 30):
        tid += 1
        trips.append({"trip_id": f"b2_{tid}", "route_id": "B2", "service_id": "WK"})
        stop_times.append({"trip_id": f"b2_{tid}", "stop_id": "S_EDGE",
                           "stop_sequence": "1", "arrival_time": _fmt(t), "departure_time": _fmt(t)})
        stop_times.append({"trip_id": f"b2_{tid}", "stop_id": "S_XFER",
                           "stop_sequence": "2", "arrival_time": _fmt(t + 20), "departure_time": _fmt(t + 20)})

    # Night trip at 05:00 on S_EDGE (outside 07:00-20:00 window, must not add dep_h)
    trips.append({"trip_id": "night_1", "route_id": "B2", "service_id": "WK"})
    stop_times.append({"trip_id": "night_1", "stop_id": "S_EDGE",
                       "stop_sequence": "1", "arrival_time": "05:00:00", "departure_time": "05:00:00"})

    # Weekend-only trip on S_WKND (must be ignored)
    trips.append({"trip_id": "sat_1", "route_id": "BW", "service_id": "SAT"})
    stop_times.append({"trip_id": "sat_1", "stop_id": "S_WKND",
                       "stop_sequence": "1", "arrival_time": "10:00:00", "departure_time": "10:00:00"})

    return {
        "calendar.txt": calendar,
        "routes.txt": routes,
        "stops.txt": stops,
        "trips.txt": trips,
        "stop_times.txt": stop_times,
    }


# ---------------------------------------------------------------------------
# Unit tests
# ---------------------------------------------------------------------------

def test_route_type_to_mode():
    assert bt.route_type_to_mode("0") == "tram"
    assert bt.route_type_to_mode("900") == "tram"
    assert bt.route_type_to_mode("2") == "rail"
    assert bt.route_type_to_mode("100") == "rail"
    assert bt.route_type_to_mode("3") == "bus"
    assert bt.route_type_to_mode("700") == "bus"
    assert bt.route_type_to_mode("11") == "trolleybus"
    assert bt.route_type_to_mode("800") == "trolleybus"
    assert bt.route_type_to_mode("invalid") == "bus"


def test_parse_gtfs_time_min():
    assert bt.parse_gtfs_time_min("07:00:00") == 420.0
    assert bt.parse_gtfs_time_min("20:30:30") == 1230.5
    assert bt.parse_gtfs_time_min("25:15:00") == 1515.0
    assert bt.parse_gtfs_time_min("") is None
    assert bt.parse_gtfs_time_min("bad") is None


def test_select_weekday_services_filters_weekends_and_nonoverlapping_dates():
    rows = [
        {"service_id": "OLD", "monday": "1", "tuesday": "1", "wednesday": "1",
         "thursday": "1", "friday": "1", "saturday": "0", "sunday": "0",
         "start_date": "20250101", "end_date": "20250601"},
        {"service_id": "CUR1", "monday": "1", "tuesday": "1", "wednesday": "1",
         "thursday": "1", "friday": "1", "saturday": "0", "sunday": "0",
         "start_date": "20260901", "end_date": "20270901"},
        {"service_id": "CUR2", "monday": "1", "tuesday": "1", "wednesday": "1",
         "thursday": "1", "friday": "1", "saturday": "0", "sunday": "0",
         "start_date": "20260801", "end_date": "20270901"},
        {"service_id": "WKND", "monday": "0", "tuesday": "0", "wednesday": "0",
         "thursday": "0", "friday": "0", "saturday": "1", "sunday": "1",
         "start_date": "20260901", "end_date": "20270901"},
    ]
    assert bt.select_weekday_services(rows) == {"CUR1", "CUR2"}
    assert bt.select_weekday_services(rows, ref_date="20250301") == {"OLD"}


def test_score_frequency_calibration():
    # 1 bus every 30 min (dep_h=2, 1 route, 1 mode) -> 12.5 (clearly bad/red)
    assert bt.score_frequency(2.0, 1, 1) == pytest.approx(12.5, abs=0.05)
    # Busy multimodal hub (dep_h=60, 10 routes, 3 modes) -> clamped 100
    assert bt.score_frequency(60.0, 10, 3) == 100.0
    # Multimodal bonus increments monotonically
    s1 = bt.score_frequency(10.0, 2, 1)
    s2 = bt.score_frequency(10.0, 2, 2)
    s3 = bt.score_frequency(10.0, 2, 3)
    s4 = bt.score_frequency(10.0, 2, 4)
    assert s2 - s1 == pytest.approx(10.0)
    assert s3 - s1 == pytest.approx(18.0)
    assert s4 - s1 == pytest.approx(24.0)


def test_score_reach_calibration():
    assert bt.score_reach(10.0) == pytest.approx(92.3, abs=0.5)
    assert bt.score_reach(15.0) == pytest.approx(80.6, abs=0.5)
    assert bt.score_reach(20.0) == pytest.approx(66.5, abs=0.5)
    assert bt.score_reach(26.0) == pytest.approx(50.0, abs=0.1)
    assert bt.score_reach(35.0) == pytest.approx(31.6, abs=0.5)
    assert bt.score_reach(45.0) == pytest.approx(19.4, abs=0.5)
    assert bt.score_reach(60.0) == pytest.approx(10.2, abs=0.5)


def test_combine_scores_geometric_mean():
    assert bt.combine_scores(100.0, 25.0) == 50
    assert bt.combine_scores(16.0, 100.0) == 40
    assert bt.combine_scores(0.0, 100.0) == 0
    assert bt.combine_scores(100.0, 100.0) == 100


def test_gtfs_network_dijkstra_transfer_and_scoring():
    tables = _synthetic_gtfs()
    stops, edges = bt.parse_gtfs_network(tables)

    # Weekend-only stop must not appear
    assert "S_WKND" not in stops
    assert set(stops.keys()) == {"S_HUB", "S_MID", "S_XFER", "S_EDGE"}

    # S_EDGE has 26 daytime departures over 13h = 2.0 dep/h (night trip ignored)
    assert stops["S_EDGE"]["dep_h"] == pytest.approx(2.0, abs=1e-6)
    assert stops["S_EDGE"]["wait_min"] == pytest.approx(15.0, abs=1e-6)
    assert stops["S_HUB"]["modes"] == frozenset({"bus", "tram"})

    # Reverse Dijkstra to single destination at S_HUB (24.749, 59.437)
    dests = (("viru", 24.749, 59.437, 1.0),)
    dtimes = bt.compute_destination_times(stops, edges, destinations=dests)
    tmap = dtimes["viru"]

    # S_HUB is at destination (0 min); S_MID reaches S_HUB in 4 min via tram T1
    assert tmap["S_HUB"] == pytest.approx(0.0, abs=0.05)
    assert tmap["S_MID"] == pytest.approx(4.0, abs=0.05)

    # S_EDGE -> S_XFER (20 min) + walk transfer (~150 m / 75 + 2.0 = ~4.0 min)
    # + S_MID -> S_HUB (4 min) ~= 28 min
    assert 27.0 < tmap["S_EDGE"] < 29.0

    # Grid & raster round-trip
    bbox = [24.68, 59.40, 24.92, 59.48]
    grid = bt.Grid(bbox=bbox, step_m=150.0)
    vals, derived = bt.build_raster_and_points(grid, stops, dtimes, destinations=dests)

    assert len(vals) == grid.cols * grid.rows
    assert len(derived) == 4

    c_hub = grid.cell_of(24.7490, 59.4370)
    c_edge = grid.cell_of(24.8500, 59.43835)
    c_gap = grid.cell_of(24.7490, 59.4460)   # ~1 km north of S_HUB (inside halo, >600m)
    c_far = grid.cell_of(24.6900, 59.4050)   # >3 km away (outside halo)

    assert vals[c_hub] > vals[c_edge] > 0
    assert vals[c_edge] < 35  # slow 1-bus/30min + long travel time
    assert vals[c_gap] == 0
    assert vals[c_far] == bt.UNKNOWN_VAL

    # Derived point schema check
    by_name = {d["tags"]["name"]: d for d in derived}
    assert set(by_name["Hub"]["tags"].keys()) == {
        "name", "dep_h", "routes", "modes", "avg_min", "score"
    }
    assert by_name["Hub"]["tags"]["modes"] == "bus,tram"
    assert by_name["Hub"]["tags"]["score"] > by_name["Edge"]["tags"]["score"]


def test_encode_wire_and_write_outputs(tmp_path):
    grid = bt.Grid(bbox=[24.70, 59.40, 24.80, 59.45], step_m=500.0)
    vals = bytearray([bt.UNKNOWN_VAL] * (grid.cols * grid.rows))
    # Verify south-to-north row order: iy=0 at minlat, iy=rows-1 at maxlat
    south_cell = grid.cell_of(24.75, 59.401)
    north_cell = grid.cell_of(24.75, 59.449)
    assert south_cell // grid.cols == 0
    assert north_cell // grid.cols == grid.rows - 1
    vals[south_cell] = 42
    vals[north_cell] = 88

    derived = [{"lon": 24.75, "lat": 59.43, "tags": {
        "name": "Test", "dep_h": 10.0, "routes": 2,
        "modes": "bus", "avg_min": 20.0, "score": 60,
    }}]
    rpath, dpath = bt.write_outputs(str(tmp_path), grid, vals, derived)

    with open(rpath, encoding="utf-8") as f:
        doc = json.load(f)
    assert doc["cols"] == grid.cols
    assert doc["rows"] == grid.rows
    assert doc["half"] == 40.0
    assert doc["sigma"] == 0.4
    assert doc["per"] == 0
    assert doc["cap"] == 0
    assert doc["unknown"] == 255
    assert doc["dtype"] == "uint8"
    raw = base64.b64decode(doc["data"])
    assert len(raw) == grid.cols * grid.rows
    assert raw[south_cell] == 42
    assert raw[north_cell] == 88

    with open(dpath, encoding="utf-8") as f:
        pts = json.load(f)
    assert len(pts) == 1
    assert pts[0]["tags"]["score"] == 60
