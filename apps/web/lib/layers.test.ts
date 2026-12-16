import { describe, expect, it, vi } from "vitest";
import {
  LAYERS,
  fetchLayerPoints,
  fetchParkAreas,
  fetchWindow,
  goodnessAt,
  radiusKmFor,
  layerCacheKey,
  layerHexes,
  overpassQueryFor,
  parseOverpassElements,
  bonusSpecFor,
  snapBBoxForCache,
  stepLayerId,
  stopMode,
  tileForView,
  type BBoxLike,
} from "./layers";
// FLOOD-HOOK (#487): polygons-only carve-out for the fallback assertion.
import { isPolygonOnlyLayer } from "./layers_flood";

// SHED-HOOK (#763): polygons-only carve-out for the fallback assertion.
import { isShedLayerId } from "./layers_p4_tomtom_sheds";

// MAAPARCEL-HOOK (#491): polygons-only carve-out for the fallback assertion.
import { isPolygonOnlyMaaLayer } from "./layers_maaparcel";


// EELIS-HOOK (#488): polygons-only carve-out for the fallback assertion.
import { isEelisPolygonOnlyLayer } from "./layers_eelis";

// SEVESO-HOOK (#613): polygons-only carve-out for the fallback assertion.
import { isSevesoPolygonOnlyLayer } from "./layers_p4_seveso";

// STATELAND-HOOK (#615): polygons-only carve-out for the fallback assertion.
import { isStatelandPolygonOnlyLayer } from "./layers_p4_stateland";
// QUARRY-HOOK (#614): polygons-only carve-out for the fallback assertion.
import { isQuarryPolygonOnlyLayer } from "./layers_p4_quarry";
// DRAINAGE-HOOK (#616): polygons-only carve-out for the fallback assertion.
import { isMaaparandusPolygonOnlyLayer } from "./layers_p4_maaparandus";
// SOIL-HOOK (#617): polygons-only carve-out for the fallback assertion.
import { isSoilPolygonOnlyLayer } from "./layers_p4_soil";
// ETAK-HOOK (#618): polygons-only carve-out for the fallback assertion.
import { isEtakPolygonOnlyLayer } from "./layers_p4_etak";
// RELIEF-HOOK (#619): taste-only carve-out for the fallback assertion.
import { isReliefTasteOnlyLayer } from "./layers_p4_relief";
// CANOPY-HOOK (#620): taste-only carve-out for the fallback assertion.
import { isCanopyTasteOnlyLayer } from "./layers_p4_canopy";
// BUILDINGS-HOOK (#621): taste-only carve-out for the fallback assertion.
import { isBuildingsTasteOnlyLayer } from "./layers_p4_buildings";
// DENSITY-HOOK (#622): taste-only carve-out for the fallback assertion.
import { isDensityTasteOnlyLayer } from "./layers_p4_density";
// FOREST-HOOK (#624): polygons-only carve-out for the fallback assertion.
import { isForestPolygonOnlyLayer } from "./layers_p4_forest";
// NOISE-HOOK (#625): polygons-only carve-out for the fallback assertion.
import { isNoisePolygonOnlyLayer } from "./layers_p4_noise";

const TALLINN_BBOX: BBoxLike = { minlon: 24.5, minlat: 59.35, maxlon: 24.9, maxlat: 59.5 };

describe("layer registry", () => {
  it("binds all layers to parameters3 ids", () => {
    expect(LAYERS.map((l) => l.id)).toEqual([
      "parks",
      "transit",
      "schools",
      "walkability",
      "pedinfra",
      "cycling",
      "grocery",
      "healthcare",
      // B1-HOOK(#98): batch B1 ids (sibling batches append theirs here).
      "pets",
      "community",
      "culture",
      "nightlife",
      "libraries",
      // G07B-HOOK (#141): Group 7 env-health B ids.
      "brownsoil",
      "oiltank",
      "agriland",
      // G07D-HOOK (#143): Group 7 env-health D ids.
      "agrifield",
      "wildcorr",
      // G07C-HOOK(#142): Group 7 env-health C id (p257 proxy).
      "vectorhabitat",
      // G07-HOOK (#140): Group 7 env-health ids.
      "industprox",
      "odorsrc",
      // B5-HOOK (#102): Group 14 public-safety ids.
      "safety",
      "emergency",
      "hydrants",
      "evac",
      "dispatch",
      // G11D-HOOK (#135): Group 11 leftover-B ids (p317 is no-map).
      "mailbox",
      "postal",
      "alley",
      "trailprivacy",
      // G06B-HOOK (#139): Group 6 leftover ids.
      "plaster",
      "antiques",
      "woodfire",
      // G11C-HOOK (#134): Group 11 leftover-A ids.
      "schoolbus",
      "recspecial",
      "medspecial",
      "worship",
      "forage",
      // B6-HOOK (#133): mobility/access leftover ids (p220/p270/p386).
      "droneclear",
      "droneviab",
      "rentbleed",
      // G06-HOOK (#138): Group 6 heritage id.
      "heritage",
      // G02B-HOOK (#137): Group 2 batch-B lift-proxy id (p196 hinnang).
      "liftproxy",
      // G03-HOOK (#151): Group 3 cadastre-A drainage id.
      "drainage",
      // G03D-HOOK (#154): Group 3 cadastre-D ids (p332 moorage + p340 shoredist).
      "moorage",
      "shoredist",
      // G08A-HOOK (#167): Group 8 flood/climate A id (p69 wildfire).
      "wildfire",
      // G08D-HOOK (#170): Group 8 flood/climate-D id (p447 vernalpool).
      "vernalpool",
      // G08C-HOOK (#169): Group 8 flood/climate-C ids (p334 surgeroad + p336 slidebuf).
      "surgeroad",
      "slidebuf",
      // G08B-HOOK (#168): Group 8 flood/climate-B ids (p255 windtunnel + p333 saltspray).
      "windtunnel",
      "saltspray",
      // G05B-HOOK (#162): Group 5 plans-B ids (p106 gardens + p146 buildout).
      "gardens",
      "buildout",
      // G05D-HOOK (#164): Group 5 plans-D id (p230 strsat).
      "strsat",
      // G05A-HOOK (#161): Group 5 plans-A ids (p42 ehitus + p44 korterstock).
      "ehitus",
      "korterstock",
      // G05C-HOOK (#163): Group 5 plans-C ids (p223 commbleed + p224 windsolar + p225 viewshed).
      "commbleed",
      "windsolar",
      "viewshed",
      // G05E-HOOK (#165): Group 5 plans-E id (p381 equestrian).
      "equestrian",
      // G05F-HOOK (#166): Group 5 plans-F id (p485 upcycle).
      "upcycle",
      // G10R-HOOK (#171): Group 10 utilities-rest id (p215 skyview).
      "skyview",
      // G18A-HOOK (#172): Group 18 rest-A ids (p34 dayopen + p305 glassglare).
      "dayopen",
      "glassglare",
      // G18B-HOOK (#173): Group 18 rest-B ids (p468 fishbowl + p479 mossrisk + p405 daylight).
      "fishbowl",
      "mossrisk",
      "daylight",
      // G17A-HOOK (#177): Group 17 municipal-services-A ids (p187 compost + p311 gritbin + p312 leafdrop).
      "compost",
      "gritbin",
      "leafdrop",
      // G17B-HOOK (#178): Group 17 municipal-services-B id (p469 lawncare).
      "lawncare",
      // G17R-HOOK (#196): Group 17 HOA-rest id (p245 privroad).
      "privroad",
      // B10C-HOOK (#230): Group 10 utility ids (p53 water + p54 waste +
      // p51 fiber/mobile on TTJA/OpenCellID data — p262/p265 stay cut).
      "water",
      "waste",
      "fiber",
      "mobile",
      // OSMDAILY-HOOK (#482): OSM daily-life ids (P4-027/032/044/045/
      // 049/061 proxies; paramIds empty — parameters4 namespace).
      "dailyshop",
      "activity",
      "herd",
      "thirdplace",
      "taxidoor",
      "lastshop",
      // GTFS-HOOK (#483): GTFS stop overlay id (p15, measured-only set).
      "gtfsstops",
      // BUSMESH-HOOK (#769): transfer-node window ids (p15 third leg).
      "busmesh",
      "busmesh-sat",
      "busmesh-sun",
      // SHED-HOOK (#763): shed window ids (P4-sõiduulatus polygons).
      "shed-15-peak",
      "shed-15-offpeak",
      "shed-30-peak",
      "shed-30-offpeak",
      // DATEX-HOOK (#763): DATEX feed ids (pole live tables).
      "datex-restrictions",
      "datex-srti",
      "datex-weather",
      "datex-counters",
      "datex-cameras",
      "datex-truckpark",
      // INCIDENTS-HOOK (#763): incidents id (operator 6h cache).
      "incidents",
      // RSAFE-HOOK (#481): road-safety id (p13 roadsafety, P4-012 proxy).
      "roadsafety",
      // P4-031-HOOK (#484): senscom DIY-air id (P4-031 slice, no
      // parameters3 id — parameters3 p31 stays inspection no-map).
      "senscom",
      // STATKOV-HOOK (#485): Statamet per-KOV choropleth ids (P4-025/
      // 050/019 proxies; paramIds empty — parameters4 namespace).
      "kovmigr",
      "kovehit",
      "kovfisc",
      // P4PARK-HOOK (#479): P4 OSM parking id (P4-013 bays+lots proxy).
      "parking",
      // CARFRICTION-HOOK (#829): car-friction id (motor-vehicle
      // restrictions, sparse-kind inverted count).
      "carfriction",
      // MARUKOV-HOOK (#486): MARU per-KOV choropleth ids (p41 kovkasv +
      // p149 kovkaive + p43 kovedas + p484 kovkiirus; p421 refused).
      "kovkasv",
      "kovkaive",
      "kovedas",
      "kovkiirus",
      // FLOOD-HOOK (#487): flood-risk polygon overlay id (p112 floodzone,
      // KAUR zone-membership choropleth, polygons only).
      "floodzone",
      // P4OSM-HOOK (#480): P4 OSM walkability + darkness ids (P4-029
      // blockwalk + P4-035 darkness, mapped proxies).
      "blockwalk",
      "darkness",
      // OOKLA-HOOK (#489): Ookla quarterly-tile ids (P4-009 fixed/
      // mobile bands; paramIds empty — parameters4 namespace).
      "ookla_fixed",
      "ookla_mobile",
      // ACCBLACK-HOOK (#490): accident-blackspot id (P4-012 measured
      // slice, empty-on-purpose — parameters4 namespace).
      "accblack",

      // MAAPARCEL-HOOK (#491): kataster parcel overlay id (p364
      // omandivorm-class choropleth, polygons only).
      "maaparcel",


      // EELIS-HOOK (#488): EELIS nature-polygon ids (P4-015/024/030
      // slices; paramIds empty — parameters4 namespace, polygons only).
      "eeliskaitse",
      "eelisniit",
      "eelisraie",

      // PLANKTPR-HOOK (#492): designated-use polygon id (p47 exact fills).
      "planktpr",

      // TERVISE-HOOK (#494): Terviseamet bathing-water id (P4-024
      // tervise, measured slice — paramIds empty, parameters4 slice).
      "tervise",
      // ASUMEDIA-HOOK (#495): own-snapshot per-asum median id (dated
      // negative — parameters4 namespace, empty-on-purpose).
      "asumedia",
      // PAASTE-HOOK (#493): paaste komando id (P4-012 slice, no
      // parameters3 id — parameters3 p12 stays schools).
      "paaste",
      // GBFS-HOOK (#688): gbfs bike-share id (P4-GBFS station leg,
      // no parameters3 id).
      "gbfs",
      // SKIS-HOOK (#692): skis track id (P4-skis leisure pins, no
      // parameters3 id).
      "skis",
      // HARNO-HOOK (#687): harno quality id (P4-harno slice, no
      // parameters3 id).
      "harno",
      // VIIRS-HOOK (#719): viirs brightness-proxy id (P4-035 proxy
      // leg, no parameters3 id).
      "viirs",
      // SPORT-HOOK (#607): sport-venue slice ids (P4-048 pool/hall/
      // field — paramIds empty, parameters4 namespace).
      "sport_hall",
      "sport_field",
      "sport_pool",
      // EHIS-HOOK (#608): measured-school slice ids (P4-011
      // school/kindergarten/hobby — paramIds empty, parameters4
      // namespace; OSM `schools` tuning untouched).
      "ehis_school",
      "ehis_kindergarten",
      "ehis_hobby",
      // MEDRE-HOOK (#609): primary-care slice ids (P4-011 gp/clinic —
      // paramIds empty, parameters4 namespace, Step-1 honest-empty).
      "medre_gp",
      "medre_clinic",
      // OHUSEIRE-HOOK (#610): official air-station id (P4-031 thin
      // dots — paramIds empty, parameters4 namespace; DIY senscom
      // leg untouched).
      "ohuseire",
      // KLIIMA-HOOK (#611): climate-normals slice ids (frost/wet —
      // paramIds empty, parameters4 namespace, harvested normals).
      "kliima_frost",
      "kliima_wet",
      // POI-HOOK (#612): long-tail slice ids (library/post/pharmacy —
      // paramIds empty, parameters4 namespace, register sidecar).
      "poi_library",
      "poi_post",
      "poi_pharmacy",
      // FIXIT-HOOK (#623): report-pin id (markers only — paramIds
      // empty, parameters4 namespace, register sidecar).
      "fixit",
      // SEVESO-HOOK (#613): danger-polygon id (Päästeamet ohualad —
      // paramIds empty, parameters4 namespace, polygons only).
      "seveso",
      // STATELAND-HOOK (#615): state/auction polygon id (KATRI +
      // maaoksjon — paramIds empty, parameters4 namespace, polygons
      // only).
      "stateland",
      // QUARRY-HOOK (#614): permit/watch polygon id (Maa-amet permits —
      // paramIds empty, parameters4 namespace, polygons only).
      "quarry",
      // DRAINAGE-HOOK (#616): network/outflow shape id (maaparandus
      // GIS — paramIds empty, parameters4 namespace, polygons only).
      "maaparandus",
      // SOIL-HOOK (#617): soil contour id (Maa-amet mullastiku kaart —
      // paramIds empty, parameters4 namespace, polygons only,
      // viewport-driven).
      "soil",
      // ETAK-HOOK (#618): etak contour id (ETAK maakate/hüdro —
      // paramIds empty, parameters4 namespace, polygons only).
      "etak",
      // RELIEF-HOOK (#619): relief tint id (DTM hypsometry —
      // paramIds empty, parameters4 namespace, taste-only).
      "relief",
      // CANOPY-HOOK (#620): canopy tint id (CHM classes —
      // paramIds empty, parameters4 namespace, taste-only).
      "canopy",
      // BUILDINGS-HOOK (#621): buildings tint id (LoD1 heights —
      // paramIds empty, parameters4 namespace, taste-only).
      "buildings",
      // DENSITY-HOOK (#622): density square id (INSPIRE PD 1 km —
      // paramIds empty, parameters4 namespace, taste-only).
      "density",
      // FOREST-HOOK (#624): forest polygon id (metsamuutused bands —
      // paramIds empty, parameters4 namespace, polygons-only).
      "forest",
      // NOISE-HOOK (#625): noise band id (myrakaart Lden/Lnight —
      // paramIds empty, parameters4 namespace, polygons-only).
      "noise",
      // HARBOUR-HOOK (#627): harbour id (joined ports + AIS cells —
      // paramIds empty, parameters4 namespace, points + fills).
      "harbour",
      // KPO-HOOK (#626): kpo zone id (WFS restriction zones —
      // paramIds empty, parameters4 namespace, polygons-only).
      "kpo",
      // DELAY-HOOK (#629): delay band ids (harvested typical-delay
      // corridors — paramIds empty, parameters4 namespace,
      // polygons-only, one layer per hour band + worst).
      "delay-morning",
      "delay-midday",
      "delay-evening",
      "delay-offpeak",
      "delay-worst",
      // SILLY-HOOK (#711): silly-bundle slice ids (twelve markers-only
      // pins from the held OSM extract — paramIds empty, parameters4
      // namespace, real demo points, zero new pulls).
      "kirikukellad",
      "kajakad",
      "manguvaljakud",
      "koertepargid",
      "saunad",
      "talisuplus",
      "tanavasport",
      "vesi",
      "wc",
      "aed",
      "raamatukapid",
      "kalmistu",
      // OUTAGE-HOOK (#729): outage hetkeseis id (P4-009 power leg —
      // paramIds empty, parameters4 namespace, honest-empty until
      // the operator pull).
      "outage",
      // GENV-HOOK: environmental-exposure proxy rasters.
      "vibration",
      "lowspec",
      "flightcorr",
      "darksky",
      "coolisland",
      // TRANSITCONN-HOOK: GTFS connectivity + travel-speed raster.
      "transitconn",
    ]);
    expect(LAYERS.find((l) => l.id === "parks")?.paramIds).toEqual([19]);
    expect(LAYERS.find((l) => l.id === "transit")?.paramIds).toEqual([15]);
    expect(LAYERS.find((l) => l.id === "schools")?.paramIds).toEqual([12, 123]);
    // G07B-HOOK (#141): env-health B param binding.
    expect(LAYERS.find((l) => l.id === "brownsoil")?.paramIds).toEqual([189]);
    expect(LAYERS.find((l) => l.id === "oiltank")?.paramIds).toEqual([202]);
    expect(LAYERS.find((l) => l.id === "agriland")?.paramIds).toEqual([227]);
    // G07D-HOOK (#143): env-health D param binding.
    expect(LAYERS.find((l) => l.id === "agrifield")?.paramIds).toEqual([409]);
    expect(LAYERS.find((l) => l.id === "wildcorr")?.paramIds).toEqual([450]);
    // G07C-HOOK(#142): env-health C param binding (p257 proxy).
    expect(LAYERS.find((l) => l.id === "vectorhabitat")?.paramIds).toEqual([257]);
    // G07-HOOK (#140): env-health param binding.
    expect(LAYERS.find((l) => l.id === "industprox")?.paramIds).toEqual([61]);
    expect(LAYERS.find((l) => l.id === "odorsrc")?.paramIds).toEqual([62]);
    // G02B-HOOK (#137): lift-proxy param binding.
    expect(LAYERS.find((l) => l.id === "liftproxy")?.paramIds).toEqual([196]);
    // B10C-HOOK (#230): utility param binding.
    expect(LAYERS.find((l) => l.id === "water")?.paramIds).toEqual([53]);
    expect(LAYERS.find((l) => l.id === "waste")?.paramIds).toEqual([54]);
    expect(LAYERS.find((l) => l.id === "fiber")?.paramIds).toEqual([51]);
    expect(LAYERS.find((l) => l.id === "mobile")?.paramIds).toEqual([51]);
    // OSMDAILY-HOOK (#482): P4 layers bind NO parameters3 number
    // (namespace lock — 44 is korterstock, 61 is industprox).
    for (const id of ["dailyshop", "activity", "herd", "thirdplace", "taxidoor", "lastshop"]) {
      expect(LAYERS.find((l) => l.id === id)?.paramIds).toEqual([]);
    }
    // GTFS-HOOK (#483): gtfsstops shares p15 with transit (fiber/mobile
    // share p51 — same precedent).
    expect(LAYERS.find((l) => l.id === "gtfsstops")?.paramIds).toEqual([15]);
    // BUSMESH-HOOK (#769): transfer-node windows share p15 (third leg —
    // transfer richness vs departure density, never double-scored).
    for (const id of ["busmesh", "busmesh-sat", "busmesh-sun"]) {
      expect(LAYERS.find((l) => l.id === id)?.paramIds).toEqual([15]);
    }
    // SHED-HOOK (#763): shed windows bind NO parameters3 number
    // (P4-sõiduulatus slice, scorer leg dim_jobs_within_30min).
    for (const id of ["shed-15-peak", "shed-15-offpeak", "shed-30-peak", "shed-30-offpeak"]) {
      expect(LAYERS.find((l) => l.id === id)?.paramIds).toEqual([]);
      expect(LAYERS.find((l) => l.id === id)?.paramLabel).toBe("P4-sõiduulatus");
    }
    // DATEX-HOOK (#763): DATEX feeds bind NO parameters3 number
    // (per-feed P4 slice labels, pole live tables).
    for (const id of ["datex-restrictions", "datex-srti", "datex-weather", "datex-counters", "datex-cameras", "datex-truckpark"]) {
      expect(LAYERS.find((l) => l.id === id)?.paramIds).toEqual([]);
    }
    expect(LAYERS.find((l) => l.id === "datex-weather")?.paramLabel).toBe("P4-teeilm");
    // INCIDENTS-HOOK (#763): incidents binds NO parameters3 number
    // (P4-intsidendid slice, scorer leg dim_teeolud).
    expect(LAYERS.find((l) => l.id === "incidents")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "incidents")?.paramLabel).toBe("P4-intsidendid");
    // STATKOV-HOOK (#485): P4 choropleth layers bind NO parameters3
    // number (namespace lock -- nearest numbers are taken map layers).
    for (const id of ["kovmigr", "kovehit", "kovfisc"]) {
      expect(LAYERS.find((l) => l.id === id)?.paramIds).toEqual([]);
    }
    // MARUKOV-HOOK (#486): MARU layers bind the flipped G16 numbers
    // (parameters3 audit params, overturn #241 verdict).
    expect(LAYERS.find((l) => l.id === "kovkasv")?.paramIds).toEqual([41]);
    expect(LAYERS.find((l) => l.id === "kovkaive")?.paramIds).toEqual([149]);
    expect(LAYERS.find((l) => l.id === "kovedas")?.paramIds).toEqual([43]);
    expect(LAYERS.find((l) => l.id === "kovkiirus")?.paramIds).toEqual([484]);
    // P4OSM-HOOK (#480): P4 slices ride paramLabel, paramIds stays []
    // (P3 verdict locks — see layers_p4osm.ts).
    expect(LAYERS.find((l) => l.id === "blockwalk")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "blockwalk")?.paramLabel).toBe("P4-029");
    expect(LAYERS.find((l) => l.id === "darkness")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "darkness")?.paramLabel).toBe("P4-035");
    // OOKLA-HOOK (#489): P4 tile layers bind NO parameters3 number
    // (namespace lock — parameters3 p9 is an inspection-group fact).
    for (const id of ["ookla_fixed", "ookla_mobile"]) {
      expect(LAYERS.find((l) => l.id === id)?.paramIds).toEqual([]);
    }
    // ACCBLACK-HOOK (#490): the P4-012 slice binds NO parameters3
    // number either (parameters4 namespace, senscom/statkov precedent).
    expect(LAYERS.find((l) => l.id === "accblack")?.paramIds).toEqual([]);

    // EELIS-HOOK (#488): P4 nature-polygon layers bind NO parameters3
    // number (namespace lock — P4-015/024/030 ride paramLabel instead).
    for (const id of ["eeliskaitse", "eelisniit", "eelisraie"]) {
      expect(LAYERS.find((l) => l.id === id)?.paramIds).toEqual([]);
    }

    // PLANKTPR-HOOK (#492): planktpr binds p47 (designated use — the
    // G05A no-map row it graduates; OSM landuse stays out by design).
    expect(LAYERS.find((l) => l.id === "planktpr")?.paramIds).toEqual([47]);

    // TERVISE-HOOK (#494): tervise rides paramLabel, paramIds stays []
    // (parameters4 P4-024 slice, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "tervise")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "tervise")?.paramLabel).toBe("P4-024");
    // ASUMEDIA-HOOK (#495): asumedia binds NO parameters3 number
    // (namespace lock — the asking-median leg is distinct from P4-002
    // closed medians and P4-038 gap; statkov/accblack precedent).
    expect(LAYERS.find((l) => l.id === "asumedia")?.paramIds).toEqual([]);
    // PAASTE-HOOK (#493): paaste binds NO parameters3 number
    // (namespace lock — 12 is schools).
    expect(LAYERS.find((l) => l.id === "paaste")?.paramIds).toEqual([]);
    // GBFS-HOOK (#688): gbfs binds NO parameters3 number (P4-GBFS
    // micromobility slice, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "gbfs")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "gbfs")?.paramLabel).toBe("P4-GBFS");
    // SKIS-HOOK (#692): skis binds NO parameters3 number (P4-skis
    // leisure pins, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "skis")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "skis")?.paramLabel).toBe("P4-skis");
    // HARNO-HOOK (#687): harno binds NO parameters3 number (P4-harno
    // quality slice, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "harno")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "harno")?.paramLabel).toBe("P4-harno");
    // VIIRS-HOOK (#719): viirs rides paramLabel, paramIds stays []
    // (parameters4 P4-035 proxy slice, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "viirs")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "viirs")?.paramLabel).toBe("P4-035");
    // OUTAGE-HOOK (#729): outage rides paramLabel, paramIds stays []
    // (parameters4 P4-009 power slice shared with the ookla throughput
    // slices BY DESIGN — different legs, never double-scored).
    expect(LAYERS.find((l) => l.id === "outage")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "outage")?.paramLabel).toBe("P4-009");
    // SPORT-HOOK (#607): sport slices ride paramLabel, paramIds stays
    // [] (parameters4 P4-048 slices, no parameters3 number).
    for (const id of ["sport_hall", "sport_field", "sport_pool"]) {
      expect(LAYERS.find((l) => l.id === id)?.paramIds).toEqual([]);
      expect(LAYERS.find((l) => l.id === id)?.paramLabel).toBe("P4-048");
    }
    // EHIS-HOOK (#608): ehis slices ride paramLabel, paramIds stays
    // [] (parameters4 P4-011 slices, no parameters3 number).
    for (const id of ["ehis_school", "ehis_kindergarten", "ehis_hobby"]) {
      expect(LAYERS.find((l) => l.id === id)?.paramIds).toEqual([]);
      expect(LAYERS.find((l) => l.id === id)?.paramLabel).toBe("P4-011");
    }
    // MEDRE-HOOK (#609): medre slices ride paramLabel, paramIds stays
    // [] (parameters4 P4-011 GP-half slices, no parameters3 number;
    // shared with the EHIS school slices by scorer design — distinct
    // slices, distinct dim keys, no double-score).
    for (const id of ["medre_gp", "medre_clinic"]) {
      expect(LAYERS.find((l) => l.id === id)?.paramIds).toEqual([]);
      expect(LAYERS.find((l) => l.id === id)?.paramLabel).toBe("P4-011");
    }
    // OHUSEIRE-HOOK (#610): station layer rides paramLabel,
    // paramIds stays [] (parameters4 P4-031 slice shared with the DIY
    // senscom leg by scorer design — distinct slices, no double-score).
    expect(LAYERS.find((l) => l.id === "ohuseire")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "ohuseire")?.paramLabel).toBe("P4-031");
    // KLIIMA-HOOK (#611): kliima slices ride per-slice paramLabel,
    // paramIds stays [] (parameters4 station legs, no parameters3
    // number — distinct labels per slice, unlike the shared P4-011).
    expect(LAYERS.find((l) => l.id === "kliima_frost")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "kliima_frost")?.paramLabel).toBe("P4-kliima talv");
    expect(LAYERS.find((l) => l.id === "kliima_wet")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "kliima_wet")?.paramLabel).toBe("P4-kliima sademed");
    // POI-HOOK (#612): poi slices ride per-slice paramLabel, paramIds
    // stays [] (parameters4 long-tail slices, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "poi_library")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "poi_library")?.paramLabel).toBe("P4-poi raamatukogu");
    expect(LAYERS.find((l) => l.id === "poi_post")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "poi_post")?.paramLabel).toBe("P4-poi post");
    expect(LAYERS.find((l) => l.id === "poi_pharmacy")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "poi_pharmacy")?.paramLabel).toBe("P4-poi apteek");
    // FIXIT-HOOK (#623): fixit rides paramLabel, paramIds stays []
    // (parameters4 report pins, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "fixit")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "fixit")?.paramLabel).toBe("P4-kaebused");
    // SEVESO-HOOK (#613): seveso rides paramLabel, paramIds stays []
    // (parameters4 danger polygons, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "seveso")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "seveso")?.paramLabel).toBe("P4-ohuala");
    // STATELAND-HOOK (#615): stateland rides paramLabel, paramIds stays []
    // (parameters4 state/auction polygons, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "stateland")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "stateland")?.paramLabel).toBe("P4-riigimaa");    expect(LAYERS.find((l) => l.id === "stateland")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "stateland")?.paramLabel).toBe("P4-riigimaa");
    // QUARRY-HOOK (#614): quarry rides paramLabel, paramIds stays []
    // (parameters4 permit polygons, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "quarry")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "quarry")?.paramLabel).toBe("P4-maavara");
    // DRAINAGE-HOOK (#616): drainage rides paramLabel, paramIds stays []
    // (parameters4 network shapes, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "maaparandus")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "maaparandus")?.paramLabel).toBe("P4-kuivendus");
    // SOIL-HOOK (#617): soil rides paramLabel, paramIds stays []
    // (parameters4 soil contours, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "soil")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "soil")?.paramLabel).toBe("P4-muld");
    // ETAK-HOOK (#618): etak rides paramLabel, paramIds stays []
    // (parameters4 contours, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "etak")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "etak")?.paramLabel).toBe("P4-etak");
    // RELIEF-HOOK (#619): relief rides paramLabel, paramIds stays []
    // (parameters4 tint, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "relief")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "relief")?.paramLabel).toBe("P4-reljeef");
    // CANOPY-HOOK (#620): canopy rides paramLabel, paramIds stays []
    // (parameters4 tint, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "canopy")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "canopy")?.paramLabel).toBe("P4-võra");
    // BUILDINGS-HOOK (#621): buildings rides paramLabel, paramIds stays []
    // (parameters4 tint, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "buildings")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "buildings")?.paramLabel).toBe("P4-hooned");
    // DENSITY-HOOK (#622): density rides paramLabel, paramIds stays []
    // (parameters4 squares, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "density")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "density")?.paramLabel).toBe("P4-asustus");
    // FOREST-HOOK (#624): forest rides paramLabel, paramIds stays []
    // (parameters4 polygons, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "forest")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "forest")?.paramLabel).toBe("P4-mets");
    // NOISE-HOOK (#625): noise rides paramLabel, paramIds stays []
    // (parameters4 polygons, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "noise")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "noise")?.paramLabel).toBe("P4-müra");
    // HARBOUR-HOOK (#627): harbour rides paramLabel, paramIds stays []
    // (parameters4 points+fills, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "harbour")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "harbour")?.paramLabel).toBe("P4-sadam");
    // KPO-HOOK (#626): kpo rides paramLabel, paramIds stays []
    // (parameters4 polygons-only, no parameters3 number).
    expect(LAYERS.find((l) => l.id === "kpo")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "kpo")?.paramLabel).toBe("P4-kitsendus");
    // DELAY-HOOK (#629): delay rides paramLabel, paramIds stays []
    // (parameters4 polygons-only, no parameters3 number).
    for (const id of ["delay-morning", "delay-midday", "delay-evening", "delay-offpeak", "delay-worst"]) {
      expect(LAYERS.find((l) => l.id === id)?.paramIds).toEqual([]);
      expect(LAYERS.find((l) => l.id === id)?.paramLabel).toBe("P4-viivitus");
    }
  });

  it("wires the B10C utility layers with locked calibration", () => {
    // Drift guard: hook specs must equal BATCH10C_BONUS/BATCH10C_DECAY in
    // layers_batch10c.ts and the Python builder LAYER_DEFAULTS (parsed by
    // test_batch_b10c.py). Mobile is measured-coverage discs,
    // self-scaling, no half.
    expect(bonusSpecFor("water")).toEqual({ kind: "area", half: 1 });
    expect(bonusSpecFor("waste")).toEqual({ kind: "area", half: 6 });
    expect(bonusSpecFor("fiber")).toEqual({ kind: "area", half: 50 });
    expect(bonusSpecFor("mobile")).toEqual({ kind: "cover", sigma: 1.0 });
    expect(radiusKmFor("water")).toBe(0.5);
    expect(radiusKmFor("waste")).toBe(0.3);
    expect(radiusKmFor("fiber")).toBe(0.3);
    expect(radiusKmFor("mobile")).toBe(1.0);
    expect(overpassQueryFor("waste", TALLINN_BBOX)).toContain("waste_disposal");
    expect(overpassQueryFor("water", TALLINN_BBOX)).toContain("drinking_water");
  });

  it("wires the OSMDAILY daily-life layers with locked calibration", () => {
    // Drift guard: hook specs must equal OSMDAILY_BONUS/OSMDAILY_DECAY
    // in layers_osmdaily.ts (probe-locked 2026-09-13, see its header).
    expect(bonusSpecFor("dailyshop")).toEqual({ kind: "area", half: 8 });
    expect(bonusSpecFor("activity")).toEqual({ kind: "area", half: 12 });
    expect(bonusSpecFor("herd")).toEqual({ kind: "area", half: 3 });
    expect(bonusSpecFor("thirdplace")).toEqual({ kind: "area", half: 12 });
    expect(bonusSpecFor("taxidoor")).toEqual({ kind: "area", half: 30 });
    expect(bonusSpecFor("lastshop")).toEqual({ kind: "area", half: 12 });
    expect(radiusKmFor("dailyshop")).toBe(0.5);
    expect(radiusKmFor("activity")).toBe(0.4);
    expect(radiusKmFor("herd")).toBe(1.0);
    expect(radiusKmFor("thirdplace")).toBe(0.5);
    expect(radiusKmFor("taxidoor")).toBe(0.3);
    expect(radiusKmFor("lastshop")).toBe(0.5);
    expect(overpassQueryFor("lastshop", TALLINN_BBOX)).toContain("pharmacy");
    expect(overpassQueryFor("herd", TALLINN_BBOX)).toContain("museum");
  });

  it("wires the G02B lift proxy with locked calibration", () => {
    // Drift guard: hook specs must equal G02B_HALVES/G02B_DECAY in
    // layers_group02b.ts and the Python builder (parsed by
    // test_batch_g02b.py).
    expect(bonusSpecFor("liftproxy")).toEqual({ kind: "area", half: 2 });
    expect(radiusKmFor("liftproxy")).toBe(0.3);
    expect(overpassQueryFor("liftproxy", TALLINN_BBOX)).toContain("building:levels");
  });

  it("wires the G03 drainage proxy with locked calibration", () => {
    // Drift guard: hook spec must equal G03_CAL in layers_group03.ts and
    // the Python builder (parsed by test_batch_g03.py).
    expect(bonusSpecFor("drainage")).toEqual({ kind: "quiet", halfM: 300 });
    expect(radiusKmFor("drainage")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "drainage")?.paramIds).toEqual([50]);
    expect(overpassQueryFor("drainage", TALLINN_BBOX)).toContain("coastline");
  });

  it("wires the G03D moorage + shoredist layers with locked calibration", () => {
    // Drift guard: hook specs must equal G03D_CAL in layers_group03d.ts
    // and the Python builder (parsed by test_batch_g03d.py).
    expect(bonusSpecFor("moorage")).toEqual({ kind: "area", half: 1 });
    expect(radiusKmFor("moorage")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "moorage")?.paramIds).toEqual([332]);
    expect(overpassQueryFor("moorage", TALLINN_BBOX)).toContain("marina");
    expect(bonusSpecFor("shoredist")).toEqual({ kind: "quiet", halfM: 100 });
    expect(radiusKmFor("shoredist")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "shoredist")?.paramIds).toEqual([340]);
    expect(overpassQueryFor("shoredist", TALLINN_BBOX)).toContain("coastline");
  });

  it("wires the G08A wildfire proxy with locked calibration", () => {
    // Drift guard: hook spec must equal G08A_CAL in layers_group08a.ts
    // and the Python builder (parsed by test_batch_g08a.py).
    expect(bonusSpecFor("wildfire")).toEqual({ kind: "quiet", halfM: 100 });
    expect(radiusKmFor("wildfire")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "wildfire")?.paramIds).toEqual([69]);
    expect(overpassQueryFor("wildfire", TALLINN_BBOX)).toContain("forest");
  });

  it("wires the G08D vernalpool layer with locked calibration", () => {
    // G08D-HOOK (#170): drift guard — hook spec must equal G08D_CAL in
    // layers_group08d.ts and the Python builder (parsed by
    // test_batch_g08d.py).
    expect(bonusSpecFor("vernalpool")).toEqual({ kind: "quiet", halfM: 300 });
    expect(radiusKmFor("vernalpool")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "vernalpool")?.paramIds).toEqual([447]);
    expect(overpassQueryFor("vernalpool", TALLINN_BBOX)).toContain("intermittent");
  });

  it("wires the G08C surgeroad + slidebuf layers with locked calibration", () => {
    // Drift guard: hook specs must equal G08C_CAL in layers_group08c.ts
    // and the Python builder (parsed by test_batch_g08c_flood.py).
    expect(bonusSpecFor("surgeroad")).toEqual({ kind: "quiet", halfM: 150 });
    expect(radiusKmFor("surgeroad")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "surgeroad")?.paramIds).toEqual([334]);
    expect(overpassQueryFor("surgeroad", TALLINN_BBOX)).toContain("highway");
    expect(bonusSpecFor("slidebuf")).toEqual({ kind: "quiet", halfM: 100 });
    expect(radiusKmFor("slidebuf")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "slidebuf")?.paramIds).toEqual([336]);
    expect(overpassQueryFor("slidebuf", TALLINN_BBOX)).toContain("cliff");
  });

  it("wires the G08B windtunnel + saltspray layers with locked calibration", () => {
    // Drift guard: hook specs must equal G08B_CAL in layers_group08b.ts
    // and the Python builder (parsed by test_batch_g08b.py).
    expect(bonusSpecFor("windtunnel")).toEqual({ kind: "quiet", halfM: 200 });
    expect(radiusKmFor("windtunnel")).toBe(0.2);
    expect(LAYERS.find((l) => l.id === "windtunnel")?.paramIds).toEqual([255]);
    expect(overpassQueryFor("windtunnel", TALLINN_BBOX)).toContain("building:levels");
    expect(bonusSpecFor("saltspray")).toEqual({ kind: "quiet", halfM: 500 });
    expect(radiusKmFor("saltspray")).toBe(0.5);
    expect(LAYERS.find((l) => l.id === "saltspray")?.paramIds).toEqual([333]);
    expect(overpassQueryFor("saltspray", TALLINN_BBOX)).toContain("coastline");
  });

  it("wires the G05D strsat layer with locked calibration", () => {
    // G05D-HOOK (#164): drift guard — hook spec must equal G05D_CAL in
    // layers_group05d.ts and the Python builder (parsed by
    // test_batch_g05d.py).
    expect(bonusSpecFor("strsat")).toEqual({ kind: "avoid", half: 0.35 });
    expect(radiusKmFor("strsat")).toBe(0.5);
    expect(LAYERS.find((l) => l.id === "strsat")?.paramIds).toEqual([230]);
    expect(overpassQueryFor("strsat", TALLINN_BBOX)).toContain("tourism");
  });

  it("scores strsat INVERSELY via the shared avoid branch", () => {
    // G05D-HOOK (#164): near mapped beds = saturated = low score.
    const pts = [{ lat: 59.4366, lon: 24.7449 }];
    expect(goodnessAt(59.4366, 24.7449, pts, "strsat")).toBe(0);
    const half = goodnessAt(59.4366 + 0.35 / 111.2, 24.7449, pts, "strsat") as number;
    expect(Math.abs(half - 50)).toBeLessThanOrEqual(2);
    const far = goodnessAt(59.36, 24.66, pts, "strsat") as number;
    expect(far).toBeGreaterThan(90);
    expect(goodnessAt(59.4366, 24.7449, [], "strsat")).toBeNull();
  });

  it("wires the G05A ehitus + korterstock layers with locked calibration", () => {
    // Drift guard: hook specs must equal G05A_CAL in layers_group05a.ts
    // and the Python builder (parsed by test_batch_g05a.py).
    expect(bonusSpecFor("ehitus")).toEqual({ kind: "area", half: 1 });
    expect(radiusKmFor("ehitus")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "ehitus")?.paramIds).toEqual([42]);
    expect(overpassQueryFor("ehitus", TALLINN_BBOX)).toContain("construction");
    expect(bonusSpecFor("korterstock")).toEqual({ kind: "area", half: 15 });
    expect(radiusKmFor("korterstock")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "korterstock")?.paramIds).toEqual([44]);
    expect(overpassQueryFor("korterstock", TALLINN_BBOX)).toContain("apartments");
  });

  it("wires the G05C commbleed + windsolar + viewshed layers with locked calibration", () => {
    // G05C-HOOK (#163): drift guard — hook specs must equal G05C_CAL in
    // layers_group05c.ts and the Python builder (parsed by
    // test_batch_g05c.py).
    expect(bonusSpecFor("commbleed")).toEqual({ kind: "quiet", halfM: 300 });
    expect(radiusKmFor("commbleed")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "commbleed")?.paramIds).toEqual([223]);
    expect(overpassQueryFor("commbleed", TALLINN_BBOX)).toContain("commercial");
    expect(bonusSpecFor("windsolar")).toEqual({ kind: "quiet", halfM: 800 });
    expect(radiusKmFor("windsolar")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "windsolar")?.paramIds).toEqual([224]);
    expect(overpassQueryFor("windsolar", TALLINN_BBOX)).toContain("generator");
    expect(bonusSpecFor("viewshed")).toEqual({ kind: "area", half: 1 });
    expect(radiusKmFor("viewshed")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "viewshed")?.paramIds).toEqual([225]);
    expect(overpassQueryFor("viewshed", TALLINN_BBOX)).toContain("viewpoint");
  });

  it("wires the G05E equestrian layer with locked calibration", () => {
    // G05E-HOOK (#165): drift guard — hook specs must equal G05E_CAL in
    // layers_group05e.ts and the Python builder (parsed by
    // test_batch_g05e.py).
    expect(bonusSpecFor("equestrian")).toEqual({ kind: "area", half: 1 });
    expect(radiusKmFor("equestrian")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "equestrian")?.paramIds).toEqual([381]);
    expect(overpassQueryFor("equestrian", TALLINN_BBOX)).toContain("horse_riding");
    expect(overpassQueryFor("equestrian", TALLINN_BBOX)).toContain("bridleway");
  });

  it("wires the G05F upcycle layer with locked calibration", () => {
    // G05F-HOOK (#166): drift guard — hook specs must equal G05F_CAL in
    // layers_group05f.ts and the Python builder (parsed by
    // test_batch_g05f.py).
    expect(bonusSpecFor("upcycle")).toEqual({ kind: "area", half: 2 });
    expect(radiusKmFor("upcycle")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "upcycle")?.paramIds).toEqual([485]);
    expect(overpassQueryFor("upcycle", TALLINN_BBOX)).toContain("abandoned");
    // Rezoning stock, not nuisance: never the industprox/brownsoil tags.
    expect(overpassQueryFor("upcycle", TALLINN_BBOX)).not.toContain("industrial");
  });

  it("wires the G10R skyview layer with locked calibration", () => {
    // G10R-HOOK (#171): drift guard — hook specs must equal G10R_CAL in
    // layers_group10rest.ts and the Python builder (parsed by
    // test_batch_g10_rest.py).
    expect(bonusSpecFor("skyview")).toEqual({ kind: "quiet", halfM: 150 });
    expect(radiusKmFor("skyview")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "skyview")?.paramIds).toEqual([215]);
    expect(overpassQueryFor("skyview", TALLINN_BBOX)).toContain("building:levels");
    expect(overpassQueryFor("skyview", TALLINN_BBOX)).toContain("forest");
  });

  it("wires the G18A dayopen + glassglare layers with locked calibration", () => {
    // G18A-HOOK (#172): drift guard — hook specs must equal G18A_CAL in
    // layers_group18resta.ts and the Python builder (parsed by
    // test_batch_g18_resta.py).
    expect(bonusSpecFor("dayopen")).toEqual({ kind: "quiet", halfM: 150 });
    expect(radiusKmFor("dayopen")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "dayopen")?.paramIds).toEqual([34]);
    expect(overpassQueryFor("dayopen", TALLINN_BBOX)).toContain("building:levels");
    expect(bonusSpecFor("glassglare")).toEqual({ kind: "quiet", halfM: 200 });
    expect(radiusKmFor("glassglare")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "glassglare")?.paramIds).toEqual([305]);
    expect(overpassQueryFor("glassglare", TALLINN_BBOX)).toContain("building:material");
  });

  it("wires the G18B fishbowl + mossrisk + daylight layers with locked calibration", () => {
    // G18B-HOOK (#173): drift guard — hook specs must equal G18B_CAL in
    // layers_group18restb.ts and the Python builder (parsed by
    // test_batch_g18_restb.py).
    expect(bonusSpecFor("fishbowl")).toEqual({ kind: "quiet", halfM: 150 });
    expect(radiusKmFor("fishbowl")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "fishbowl")?.paramIds).toEqual([468]);
    expect(overpassQueryFor("fishbowl", TALLINN_BBOX)).toContain("highway");
    expect(bonusSpecFor("mossrisk")).toEqual({ kind: "quiet", halfM: 250 });
    expect(radiusKmFor("mossrisk")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "mossrisk")?.paramIds).toEqual([479]);
    expect(overpassQueryFor("mossrisk", TALLINN_BBOX)).toContain("forest");
    expect(bonusSpecFor("daylight")).toEqual({ kind: "sparse", half: 150 });
    expect(radiusKmFor("daylight")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "daylight")?.paramIds).toEqual([405]);
    expect(overpassQueryFor("daylight", TALLINN_BBOX)).toContain("building");
  });

  it("wires the G17A compost + gritbin + leafdrop layers with locked calibration", () => {
    // G17A-HOOK (#177): drift guard — hook specs must equal G17A_CAL in
    // layers_group17a.ts and the Python builder (parsed by
    // test_batch_g17_a.py).
    expect(bonusSpecFor("compost")).toEqual({ kind: "area", half: 1 });
    expect(radiusKmFor("compost")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "compost")?.paramIds).toEqual([187]);
    expect(overpassQueryFor("compost", TALLINN_BBOX)).toContain("recycling");
    expect(bonusSpecFor("gritbin")).toEqual({ kind: "area", half: 1 });
    expect(radiusKmFor("gritbin")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "gritbin")?.paramIds).toEqual([311]);
    expect(overpassQueryFor("gritbin", TALLINN_BBOX)).toContain("grit_bin");
    expect(bonusSpecFor("leafdrop")).toEqual({ kind: "area", half: 1 });
    expect(radiusKmFor("leafdrop")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "leafdrop")?.paramIds).toEqual([312]);
    expect(overpassQueryFor("leafdrop", TALLINN_BBOX)).toContain("waste_disposal");
  });

  it("wires the RSAFE roadsafety layer with locked calibration", () => {
    // RSAFE-HOOK (#481): drift guard — hook specs must equal RSAFE_CAL in
    // layers_roadsafety.ts and the Python builder (parsed by
    // test_batch_rsafety_osm.py).
    expect(bonusSpecFor("roadsafety")).toEqual({ kind: "area", half: 60 });
    expect(radiusKmFor("roadsafety")).toBe(0.5);
    expect(LAYERS.find((l) => l.id === "roadsafety")?.paramIds).toEqual([13]);
    expect(overpassQueryFor("roadsafety", TALLINN_BBOX)).toContain("crossing");
    expect(overpassQueryFor("roadsafety", TALLINN_BBOX)).toContain("traffic_calming");
  });

  it("wires the OOKLA quarterly-tile layers with locked calibration", () => {
    // OOKLA-HOOK (#489): drift guard — hook specs must equal
    // OOKLA_BANDS/OOKLA_RADIUS_M/OOKLA_MIN_TESTS in layers_p4_ookla.ts
    // and _SPEED_BANDS/OOKLA_RADIUS_M/OOKLA_MIN_TESTS in
    // services/scoring/dims_p4_ookla.py (pinned by
    // layers_p4_ookla.test.ts too).
    const spec = {
      kind: "tileband",
      radiusM: 1000,
      minTests: 5,
      weak: 35,
      mid: 55,
      strong: 75,
      top: 85,
    };
    expect(bonusSpecFor("ookla_fixed")).toEqual(spec);
    expect(bonusSpecFor("ookla_mobile")).toEqual(spec);
    expect(radiusKmFor("ookla_fixed")).toBe(1.0);
    expect(radiusKmFor("ookla_mobile")).toBe(1.0);
    expect(LAYERS.find((l) => l.id === "ookla_fixed")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "ookla_mobile")?.paramIds).toEqual([]);
    expect(overpassQueryFor("ookla_fixed", TALLINN_BBOX)).toContain("ookla-open-data");
    expect(overpassQueryFor("ookla_mobile", TALLINN_BBOX)).toContain("type=mobile");
  });

  it("wires the G17B lawncare layer with locked calibration", () => {
    // G17B-HOOK (#178): drift guard — hook specs must equal G17B_CAL in
    // layers_group17b.ts and the Python builder (parsed by
    // test_batch_g17_b.py).
    expect(bonusSpecFor("lawncare")).toEqual({ kind: "area", half: 20 });
    expect(radiusKmFor("lawncare")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "lawncare")?.paramIds).toEqual([469]);
    expect(overpassQueryFor("lawncare", TALLINN_BBOX)).toContain("grass");
  });

  it("wires the P4 parking layer with locked calibration", () => {
    // P4PARK-HOOK (#479): drift guard — hook specs must equal
    // P4PARK_CAL in layers_p4_parking.ts and the Python builder
    // (parsed by test_batch_p4_parking.py).
    expect(bonusSpecFor("parking")).toEqual({ kind: "area", half: 75 });
    expect(radiusKmFor("parking")).toBe(0.8);
    expect(LAYERS.find((l) => l.id === "parking")?.paramIds).toEqual([4013]);
    expect(overpassQueryFor("parking", TALLINN_BBOX)).toContain("parking");
  });

  it("wires the carfriction layer with locked calibration", () => {
    // CARFRICTION-HOOK (#829): drift guard — hook specs must equal
    // CARFRICTION_CAL in layers_p4_carfriction.ts and the Python builder
    // (parsed by test_batch_carfriction.py).
    expect(bonusSpecFor("carfriction")).toEqual({ kind: "sparse", half: 60 });
    expect(radiusKmFor("carfriction")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "carfriction")?.paramIds).toEqual([]);
    expect(LAYERS.find((l) => l.id === "carfriction")?.paramLabel).toBe("P4-auto");
    expect(overpassQueryFor("carfriction", TALLINN_BBOX)).toContain("motor_vehicle");
  });

  it("wires the G17R privroad layer with locked calibration", () => {
    // G17R-HOOK (#196): drift guard — hook specs must equal G17R_CAL in
    // layers_group17rest.ts and the Python builder (parsed by
    // test_batch_g17_rest.py).
    expect(bonusSpecFor("privroad")).toEqual({ kind: "quiet", halfM: 200 });
    expect(radiusKmFor("privroad")).toBe(0.3);
    expect(LAYERS.find((l) => l.id === "privroad")?.paramIds).toEqual([245]);
    expect(overpassQueryFor("privroad", TALLINN_BBOX)).toContain("private");
  });

  it("every layer explains green=good / red=bad in Estonian", () => {
    for (const l of LAYERS) {
      expect(l.title.length).toBeGreaterThan(0);
      expect(l.goodLabel.length).toBeGreaterThan(0);
      expect(l.badLabel.length).toBeGreaterThan(0);
      expect(l.source.length).toBeGreaterThan(0);
      // FLOOD-HOOK (#487): polygons-only layers carry NO demo points — a
      // demo point would paint a fake gradient splat (pinned by
      // layers_flood.test.ts). Every other layer keeps fallback points.
      // MAAPARCEL-HOOK (#491): polygon-only layers carry no demo points
      // (a demo point would paint a fake gradient splat).
      // EELIS-HOOK (#488): eelis polygon layers likewise carry NO demo
      // points (pinned by layers_eelis.test.ts).
      // PLANKTPR-HOOK (#492): polygons-only layer with no honest demo
      // points — the fallback is EMPTY by documented decision (see
      // layers_planktpr.ts); the client renders the empty field, never
      // faked fills. Pinned exactly so no demo junk can creep in.
      // ASUMEDIA-HOOK (#495): dated-negative layer with no honest demo
      // medians — the fallback is EMPTY by documented decision (see
      // layers_asumedia.ts); demo points would paint a fake gradient
      // splat on a future exact-fill choropleth.
      if (l.id === "planktpr" || l.id === "asumedia") {
        expect(l.fallbackPoints).toEqual([]);
        continue;
      }
      // PAASTE-HOOK (#493): paaste is the honest-empty exception — ZERO
      // fallback points BY HONESTY (no verified komando coordinates
      // exist; addresses are not points, never invent stations). The
      // demo fallback renders "DEMO-varu · 0 punkti" + the EI OLE
      // source (pinned in layers_paaste.test.ts). CONTRACT CHANGE
      // surfaced for the reviewer (AGENTS.md §7.5): approve by merging,
      // or reject by demanding a verified anchor point.
      if (l.id === "paaste") {
        expect(l.fallbackPoints).toEqual([]);
        continue;
      }
      // GBFS-HOOK (#688): gbfs is the same honest-empty shape —
      // ZERO fallback points BY HONESTY (no keyless feed verified;
      // invented fallback dots would be fake stations). Pinned in
      // layers_p4_gbfs.test.ts.
      if (l.id === "gbfs") {
        expect(l.fallbackPoints).toEqual([]);
        continue;
      }
      // SKIS-HOOK (#692): skis is the same honest-empty shape —
      // ZERO fallback points off-season BY HONESTY (last winter's
      // tracks are never carried over — stale groomed dots would be
      // fake snow). Pinned in layers_p4_skis.test.ts.
      if (l.id === "skis") {
        expect(l.fallbackPoints).toEqual([]);
        continue;
      }
      // HARNO-HOOK (#687): harno is the same honest-empty shape —
      // ZERO fallback points BY HONESTY (no annual snapshot;
      // invented fallback dots would be fake schools). Pinned in
      // layers_p4_harno.test.ts.
      if (l.id === "harno") {
        expect(l.fallbackPoints).toEqual([]);
        continue;
      }
      // OUTAGE-HOOK (#729): outage is the same honest-empty shape —
      // ZERO fallback points BY HONESTY (no committed snapshot: live
      // data goes stale in minutes; the route serves the fresh
      // operator sidecar, never a hand-placed calm point). Pinned in
      // layers_p4_outage.test.ts.
      if (l.id === "outage") {
        expect(l.fallbackPoints).toEqual([]);
        continue;
      }
      // MEDRE-HOOK (#609): medre slices are the Step-1 honest-empty
      // exception — ZERO fallback points BY HONESTY (no ADS join
      // owned: zero joined points exist; addresses are not points,
      // never invent clinics — paaste precedent). Pinned in
      // layers_p4_medre.test.ts; Step 2 fills joined points and this
      // exception narrows to the slices that stay unjoined.
      if (l.id === "medre_gp" || l.id === "medre_clinic") {
        expect(l.fallbackPoints).toEqual([]);
        continue;
      }
      // HARBOUR-HOOK (#627): harbour is the same honest-empty shape —
      // ZERO fallback points BY HONESTY (ports come from the snapshot
      // sidecar on the point path; invented fallback dots would be
      // fake ports). Pinned in layers_p4_harbour.test.ts.
      if (l.id === "harbour") {
        expect(l.fallbackPoints).toEqual([]);
        continue;
      }
      // KPO-HOOK (#626): kpo is polygons-only — ZERO fallback
      // points BY HONESTY (zones come from the sidecar; a demo
      // point would paint a fake gradient splat).
      if (l.id === "kpo") {
        expect(l.fallbackPoints).toEqual([]);
        continue;
      }
      // DELAY-HOOK (#629): delay is polygons-only — ZERO fallback
      // points BY HONESTY (bands come from the sidecar; demo points
      // would paint fake gradient splats).
      if ((l.id as string).startsWith("delay-")) {
        expect(l.fallbackPoints).toEqual([]);
        continue;
      }
      // SHED-HOOK (#763): sheds are polygons-only — ZERO fallback
      // points BY HONESTY (fills come from the operator cache; demo
      // points would paint a fake gradient splat).
      if (isShedLayerId(l.id)) {
        expect(l.fallbackPoints).toEqual([]);
        continue;
      }
      if (isPolygonOnlyMaaLayer(l.id)) {
        expect(l.fallbackPoints).toEqual([]);
      } else if (!isPolygonOnlyLayer(l.id) && !isEelisPolygonOnlyLayer(l.id) && !isSevesoPolygonOnlyLayer(l.id) && !isStatelandPolygonOnlyLayer(l.id) && !isQuarryPolygonOnlyLayer(l.id) && !isMaaparandusPolygonOnlyLayer(l.id) && !isSoilPolygonOnlyLayer(l.id) && !isEtakPolygonOnlyLayer(l.id) && !isReliefTasteOnlyLayer(l.id) && !isCanopyTasteOnlyLayer(l.id) && !isBuildingsTasteOnlyLayer(l.id) && !isDensityTasteOnlyLayer(l.id) && !isForestPolygonOnlyLayer(l.id) && !isNoisePolygonOnlyLayer(l.id) && !isShedLayerId(l.id)) {
        expect(l.fallbackPoints.length).toBeGreaterThan(0);
      }
    }
  });
});

describe("overpass queries", () => {
  it("parks query covers the bbox and park tags", () => {
    const q = overpassQueryFor("parks", TALLINN_BBOX);
    expect(q).toContain("24.5");
    expect(q).toContain("59.35");
    expect(q).toContain("leisure");
    expect(q).toContain("park");
  });

  it("transit query asks for stops, not timetables", () => {
    const q = overpassQueryFor("transit", TALLINN_BBOX);
    expect(q).toContain("public_transport");
  });

  it("schools query covers the full ladder (variety bonus needs it)", () => {
    const q = overpassQueryFor("schools", TALLINN_BBOX);
    expect(q).toContain("amenity");
    for (const kind of ["school", "kindergarten", "university", "college"]) {
      expect(q).toContain(kind);
    }
  });
});

describe("overpass response parsing", () => {
  it("takes nodes and centered ways, skips coordless elements", () => {
    const pts = parseOverpassElements({
      elements: [
        { type: "node", id: 1, lat: 59.43, lon: 24.75 },
        { type: "way", id: 2, center: { lat: 59.44, lon: 24.76 } },
        { type: "way", id: 3 },
        { type: "node", id: 4, lat: NaN, lon: 24.75 },
      ],
    });
    expect(pts).toEqual([
      { lat: 59.43, lon: 24.75 },
      { lat: 59.44, lon: 24.76 },
    ]);
  });

  it("rejects non-object payloads", () => {
    expect(parseOverpassElements(null)).toEqual([]);
    expect(parseOverpassElements({})).toEqual([]);
  });
});

describe("goodness scoring", () => {
  const pts = [{ lat: 59.4372, lon: 24.7536 }];

  it("is 100 on top of a feature", () => {
    expect(goodnessAt(59.4372, 24.7536, pts)).toBe(100);
  });

  it("decays monotonically with distance", () => {
    const near = goodnessAt(59.4472, 24.7536, pts) as number;
    const far = goodnessAt(59.5372, 24.7536, pts) as number;
    expect(near).toBeGreaterThan(far);
    expect(far).toBeLessThan(5);
  });

  it("is null without features (no fake precision)", () => {
    expect(goodnessAt(59.43, 24.75, [])).toBeNull();
  });
});

describe("cache tile snapping", () => {
  it("snaps outward to the tile grid so nearby views share entries", () => {
    expect(
      snapBBoxForCache({ minlon: 24.62, minlat: 59.39, maxlon: 24.88, maxlat: 59.47 }, 1),
    ).toEqual({ minlon: 24, minlat: 59, maxlon: 25, maxlat: 60 });
    expect(
      snapBBoxForCache({ minlon: 24.61, minlat: 59.41, maxlon: 24.7, maxlat: 59.44 }, 1),
    ).toEqual({ minlon: 24, minlat: 59, maxlon: 25, maxlat: 60 });
    expect(
      snapBBoxForCache({ minlon: 24.62, minlat: 59.39, maxlon: 24.88, maxlat: 59.47 }, 0.5),
    ).toEqual({ minlon: 24.5, minlat: 59.0, maxlon: 25.0, maxlat: 59.5 });
  });
});

describe("view tiling", () => {
  it("tiles small views, passes large stable views through", () => {
    // Zoomed city view -> shared 1° tile.
    expect(
      tileForView({ minlon: 24.62, minlat: 59.39, maxlon: 24.88, maxlat: 59.47 }),
    ).toEqual({ minlon: 24, minlat: 59, maxlon: 25, maxlat: 60 });
    // Country view -> exact bbox (already cached, never inflated).
    const estonia = { minlon: 21.5, minlat: 57.3, maxlon: 28.5, maxlat: 59.9 };
    expect(tileForView(estonia)).toEqual(estonia);
  });
});

describe("influence radii", () => {
  // Calibrated from Tallinn score histograms so each layer's median sits
  // mid-ramp: streets discriminate instead of blobbing. Scoring uses the
  // same radii.
  it("locks transit/parks/schools radii", () => {
    // Walk-graph kernels run narrower than Euclidean crow-flies ones:
    // true walks are longer, and narrow kernels keep hub/park adjacency
    // from averaging into background green.
    expect(radiusKmFor("transit")).toBeCloseTo(0.2, 5);
    expect(radiusKmFor("parks")).toBeCloseTo(0.25, 5);
    expect(radiusKmFor("schools")).toBeCloseTo(0.8, 5);
  });
});

describe("transit stop modes", () => {
  it("classifies tram, train and bus stops; ignores the rest", () => {
    expect(stopMode({ railway: "tram_stop" })).toBe("tram");
    expect(stopMode({ railway: "station" })).toBe("train");
    expect(stopMode({ highway: "bus_stop" })).toBe("bus");
    expect(stopMode({ public_transport: "platform" })).toBe("bus");
    expect(stopMode({ amenity: "school" })).toBeNull();
    expect(stopMode(undefined)).toBeNull();
    expect(stopMode({})).toBeNull();
  });
});

describe("new layer defs", () => {
  it("maps five new layers to their spec parameter ids", () => {
    const ids = Object.fromEntries(LAYERS.map((l) => [l.id, l.paramIds]));
    expect(ids.walkability).toEqual([14]);
    expect(ids.pedinfra).toEqual([84]);
    expect(ids.cycling).toEqual([102]);
    expect(ids.grocery).toEqual([103]);
    expect(ids.healthcare).toEqual([20]);
  });

  it("locks radii and area halves for the new layers", () => {
    expect(radiusKmFor("walkability")).toBeCloseTo(0.2, 5);
    expect(radiusKmFor("pedinfra")).toBeCloseTo(0.25, 5);
    expect(radiusKmFor("cycling")).toBeCloseTo(0.3, 5);
    expect(radiusKmFor("grocery")).toBeCloseTo(0.3, 5);
    expect(radiusKmFor("healthcare")).toBeCloseTo(0.8, 5);
    expect(bonusSpecFor("grocery")).toEqual({ kind: "area", half: 6 });
    expect(bonusSpecFor("healthcare")).toEqual({ kind: "area", half: 20 });
    // Density halves, histogram-locked (Tallinn median mid-ramp each).
    expect(bonusSpecFor("walkability")).toEqual({ kind: "area", half: 300 });
    expect(bonusSpecFor("pedinfra")).toEqual({ kind: "area", half: 12 });
    expect(bonusSpecFor("cycling")).toEqual({ kind: "area", half: 3 });
  });
});

describe("bonus specs", () => {
  it("rewards park area, transit options and school variety", () => {
    expect(bonusSpecFor("parks")).toEqual({ kind: "area", half: 15 });
    expect(bonusSpecFor("transit")).toEqual({
      kind: "trips",
      half: 1500,
      modeBonus: 10,
      minModes: 2,
    });
    expect(bonusSpecFor("schools").kind).toBe("variety");
  });
});

describe("cache keys", () => {
  it("is stable under float noise and differs per layer", () => {
    const a = layerCacheKey("parks", TALLINN_BBOX);
    const noisy = layerCacheKey("parks", {
      minlon: 24.5000001,
      minlat: 59.3500001,
      maxlon: 24.9000001,
      maxlat: 59.5000001,
    });
    expect(noisy).toBe(a);
    expect(layerCacheKey("transit", TALLINN_BBOX)).not.toBe(a);
    expect(layerCacheKey("parks", { ...TALLINN_BBOX, maxlon: 25.9 })).not.toBe(a);
  });
});

describe("layer fetch via the server proxy", () => {
  const liveBody = {
    points: [{ lat: 59.43, lon: 24.75 }],
    provenance: "live",
    ageMs: 0,
  };

  it("calls our API route with the bbox, not Overpass directly", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(liveBody),
    });
    await fetchLayerPoints("parks", TALLINN_BBOX, fetchImpl);
    const url = String(fetchImpl.mock.calls[0][0]);
    expect(url.startsWith("/api/layers/parks?")).toBe(true);
    expect(url).toContain("24.5");
    expect(url).toContain("59.35");
  });

  it("passes live/cache/stale/snapshot/empty provenance through as real (non-demo) data", async () => {
    for (const provenance of ["live", "cache", "stale", "snapshot", "empty"] as const) {
      const fetchImpl = vi.fn().mockResolvedValue({
        ok: true,
        json: () => Promise.resolve({ ...liveBody, provenance, ageMs: 123 }),
      });
      const res = await fetchLayerPoints("parks", TALLINN_BBOX, fetchImpl);
      expect(res.live).toBe(true);
      expect(res.provenance).toBe(provenance);
      expect(res.points).toEqual([{ lat: 59.43, lon: 24.75 }]);
    }
  });

  it("passes the outage reliability payload through untouched (#780)", async () => {
    const reliability = { windowDays: 28, tallinn: { nObs: 100 } };
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ ...liveBody, reliability }),
    });
    const res = await fetchLayerPoints("outage", TALLINN_BBOX, fetchImpl);
    expect(res.reliability).toEqual(reliability);
    const bareImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve(liveBody),
    });
    const plain = await fetchLayerPoints("parks", TALLINN_BBOX, bareImpl);
    expect(plain.reliability).toBeUndefined();
  });

  it("passes feature tags, weights and areas through, dropping malformed ones", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          points: [
            { lat: 59.43, lon: 24.75, tags: { amenity: "school" }, t: 974 },
            { lat: 59.44, lon: 24.76, tags: { amenity: 42 }, t: 42 },
            { lat: 59.45, lon: 24.77, t: "heavy" },
            { lat: 59.46, lon: 24.78, a: 57 },
            { lat: 59.47, lon: 24.79, a: -5 },
          ],
          provenance: "live",
          ageMs: 0,
        }),
    });
    const res = await fetchLayerPoints("schools", TALLINN_BBOX, fetchImpl);
    expect(res.points).toEqual([
      { lat: 59.43, lon: 24.75, tags: { amenity: "school" }, t: 974 },
      { lat: 59.44, lon: 24.76, t: 42 },
      { lat: 59.45, lon: 24.77 },
      { lat: 59.46, lon: 24.78, a: 57 },
      { lat: 59.47, lon: 24.79 },
    ]);
  });

  it("passes the walk raster and distance through, dropping malformed rasters", async () => {
    const raster = {
      cols: 2,
      rows: 2,
      bbox: TALLINN_BBOX,
      step_m: 75,
      half: 1500,
      sigma: 0.2,
      per: 0,
      cap: 0,
      unknown: 255,
      dtype: "uint8",
      data: Buffer.from([80, 255, 40, 60]).toString("base64"),
    };
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({ ...liveBody, raster, distance: "walk" }),
    });
    const res = await fetchLayerPoints("transit", TALLINN_BBOX, fetchImpl);
    expect(res.raster).toEqual(raster);
    expect(res.distance).toBe("walk");
    const badImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ ...liveBody, raster: { ...raster, cols: 0 }, distance: "walk" }),
    });
    const bad = await fetchLayerPoints("transit", TALLINN_BBOX, badImpl);
    expect(bad.raster).toBeNull();
    expect(bad.distance).toBe("euclidean");
  });

  it("fetches per-view windows with clamped grids, null on failure", async () => {
    const doc = {
      cols: 64,
      rows: 64,
      bbox: TALLINN_BBOX,
      step_m: 12,
      half: 6,
      sigma: 0.3,
      per: 0,
      cap: 0,
      unknown: 255,
      dtype: "uint8",
      data: Buffer.alloc(64 * 64, 50).toString("base64"),
    };
    const seen: string[] = [];
    const fetchImpl = vi.fn().mockImplementation((url: string) => {
      seen.push(url);
      return Promise.resolve({ ok: true, json: () => Promise.resolve(doc) });
    });
    const res = await fetchWindow("grocery", TALLINN_BBOX, fetchImpl);
    expect(res?.cols).toBe(64);
    expect(seen[0]).toContain("/api/layers/grocery/window?");
    expect(seen[0]).toContain("cols=");
    // County-wide view clamps to 512.
    await fetchWindow("grocery", { minlon: 20, minlat: 55, maxlon: 30, maxlat: 62 }, fetchImpl);
    expect(seen[1]).toContain("cols=512");
    // HTTP failure and garbage degrade to null (points-splat fallback).
    const badImpl = vi.fn().mockResolvedValue({ ok: false });
    expect(await fetchWindow("grocery", TALLINN_BBOX, badImpl)).toBeNull();
    const throwImpl = vi.fn().mockRejectedValue(new Error("down"));
    expect(await fetchWindow("grocery", TALLINN_BBOX, throwImpl)).toBeNull();
  });

  it("rejects rasters using the wrong wire keys (regression: stepM vs step_m)", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          ...liveBody,
          raster: {
            cols: 2,
            rows: 2,
            bbox: TALLINN_BBOX,
            stepM: 75, // wrong: the Python builder writes step_m
            half: 1500,
            sigma: 0.2,
            per: 0,
            cap: 0,
            unknown: 255,
            dtype: "uint8",
            data: Buffer.from([80, 255, 40, 60]).toString("base64"),
          },
          distance: "walk",
        }),
    });
    const res = await fetchLayerPoints("transit", TALLINN_BBOX, fetchImpl);
    expect(res.raster).toBeNull();
    expect(res.distance).toBe("euclidean");
  });

  it("maps demo answers to honestly-labeled fallback points", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: () => Promise.resolve({ points: [], provenance: "demo", ageMs: null }),
    });
    const res = await fetchLayerPoints("parks", TALLINN_BBOX, fetchImpl);
    expect(res.live).toBe(false);
    expect(res.provenance).toBe("demo");
    expect(res.points.length).toBeGreaterThan(0);
  });

  it("falls back to demo when the proxy is unreachable", async () => {
    const failing = vi.fn().mockRejectedValue(new Error("boom"));
    const badStatus = vi.fn().mockResolvedValue({
      ok: false,
      json: () => Promise.resolve({}),
    });
    for (const impl of [failing, badStatus]) {
      const res = await fetchLayerPoints("parks", TALLINN_BBOX, impl);
      expect(res.live).toBe(false);
      expect(res.provenance).toBe("demo");
      expect(res.points.length).toBeGreaterThan(0);
    }
  });
});

describe("layer hexes for the map", () => {
  it("paints a scored grid over the bbox", () => {
    // Tight grid: hex centers must land inside the calibrated kernel or
    // every cell rounds to zero far out on the exponential tail.
    const hexes = layerHexes(
      "parks",
      [{ lat: 59.42, lon: 24.7 }],
      { minlon: 24.69, minlat: 59.41, maxlon: 24.71, maxlat: 59.43 },
      0.005,
    );
    expect(hexes.length).toBeGreaterThan(0);
    for (const h of hexes) {
      expect(h.h3.startsWith("parks-")).toBe(true);
      expect(h.score_goodness).toBeGreaterThanOrEqual(0);
      expect(h.score_goodness).toBeLessThanOrEqual(100);
    }
    const scores = hexes.map((h) => h.score_goodness);
    expect(Math.max(...scores)).toBeGreaterThan(Math.min(...scores));
  });
});

describe("fetchParkAreas", () => {
  const ring = [
    [24.7, 59.41],
    [24.71, 59.41],
    [24.71, 59.42],
  ];
  it("returns cleaned rings, skipping junk entries", async () => {
    const fetchImpl = vi.fn().mockResolvedValue({
      ok: true,
      json: () =>
        Promise.resolve({
          areas: [
            { b: [24.7, 59.41, 24.71, 59.42], a: 6.4, r: [ring] },
            { b: [0, 0, 1, 1], a: "huge", r: "nope" },
            null,
          ],
        }),
    });
    const areas = await fetchParkAreas(fetchImpl);
    expect(fetchImpl.mock.calls[0][0]).toBe("/api/layers/parks/areas");
    expect(areas).toEqual([{ b: [24.7, 59.41, 24.71, 59.42], a: 6.4, r: [ring] }]);
  });

  it("reads null on HTTP failure, bad shape, or throw", async () => {
    const bad = vi.fn().mockResolvedValue({ ok: false, json: () => Promise.resolve({}) });
    await expect(fetchParkAreas(bad)).resolves.toBeNull();
    const shape = vi
      .fn()
      .mockResolvedValue({ ok: true, json: () => Promise.resolve({ areas: "nope" }) });
    await expect(fetchParkAreas(shape)).resolves.toBeNull();
    const boom = vi.fn().mockRejectedValue(new Error("down"));
    await expect(fetchParkAreas(boom)).resolves.toBeNull();
  });
});

describe("layer dropdown stepping", () => {
  it("steps through LAYERS order with wrap-around", () => {
    const first = LAYERS[0].id;
    const last = LAYERS[LAYERS.length - 1].id;
    expect(stepLayerId(first, 1)).toBe(LAYERS[1].id);
    expect(stepLayerId(last, 1)).toBe(first);
    expect(stepLayerId(first, -1)).toBe(last);
    expect(stepLayerId(last, -1)).toBe(LAYERS[LAYERS.length - 2].id);
  });

  it("falls back to the first layer for unknown ids", () => {
    expect(stepLayerId("nope" as never, 1)).toBe(LAYERS[0].id);
  });
});

describe("goodnessAt kernel dispatch (carfriction / dbands / qbands)", () => {
  it("delegates carfriction to carfrictionAt (sparse inverted count)", () => {
    const dense = Array.from({ length: 60 }, () => ({ lat: 59.4374, lon: 24.7454 }));
    expect(goodnessAt(59.4374, 24.7454, dense, "carfriction")).toBe(50);
    expect(goodnessAt(59.35, 24.6, dense, "carfriction")).toBe(100);
    expect(goodnessAt(59.4374, 24.7454, [], "carfriction")).toBeNull();
  });

  it("uses exact band lookup for dbands and returns null beyond cutoff", () => {
    const pt = [{ lat: 59.4374, lon: 24.7454 }];
    // sport_hall edges: <=500m -> 80, <=1000m -> 65, <=2000m -> 50, >2000m -> null
    expect(goodnessAt(59.4374, 24.7454, pt, "sport_hall")).toBe(80);
    expect(goodnessAt(59.4374 + 0.75 / 111.2, 24.7454, pt, "sport_hall")).toBe(65);
    expect(goodnessAt(59.4374 + 1.5 / 111.2, 24.7454, pt, "sport_hall")).toBe(50);
    expect(goodnessAt(59.4374 + 3.0 / 111.2, 24.7454, pt, "sport_hall")).toBeNull();
  });

  it("uses nearest quality band for qbands and returns null beyond cutoff or without q", () => {
    const pt = [{ lat: 59.4374, lon: 24.7454, q: 75 }];
    expect(goodnessAt(59.4374, 24.7454, pt, "tervise")).toBe(75);
    expect(goodnessAt(59.4374 + 2.0 / 111.2, 24.7454, pt, "tervise")).toBeNull();
    expect(goodnessAt(59.4374, 24.7454, [{ lat: 59.4374, lon: 24.7454 }], "tervise")).toBeNull();
  });
});
