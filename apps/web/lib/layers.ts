// Parameter map layers (parameters3.md): one layer per mappable parameter,
// green = good areas, red = bad areas. Listing-specific groups (portals,
// finance, HOA, inspection, subjective taste) and Group 2 EHR building
// attributes (G02-HOOK #136) are deliberately omitted — they describe a
// deal, not a place.
//
// Points come from the local 2026-09-12 snapshot via our server proxy.
// Transit stop positions are OSM nodes joined to Peatus.ee GTFS weekday
// departures (trips/day); stops outside GTFS coverage get a documented
// default instead of a faked zero.

import { haversineKm } from "./poi";
// B1-HOOK(#98): batch B1 (Group 11 amenity) layers own their tables in
// layers_batch1.ts; each hook below is one spread/guard line.
import {
  B1_DECAY,
  B1_LAYERS,
  B1_TAGS,
  b1BonusSpecFor,
  isB1LayerId,
  type B1LayerId,
} from "./layers_batch1";
// G07B-HOOK(#141): batch G07B (Group 7 env-health B) tables live in
// ./layers_group07b (new file). That module imports layers only as
// types, so no runtime cycle.
import {
  G07B_DECAY_KM,
  G07B_LAYERS,
  G07B_TAGS,
  g07bBonusSpecFor,
  isG07BLayerId,
  type G07BLayerId,
} from "./layers_group07b";
// G07-HOOK(#140): batch G07 (Group 7 env-health) tables live in
// ./layers_group07 (new file). That module imports layers only as types,
// so no runtime cycle.
import {
  G07_DECAY_KM,
  G07_LAYERS,
  G07_TAGS,
  g07BonusSpecFor,
  isG07LayerId,
  type G07LayerId,
} from "./layers_group07";
// B5-HOOK(#102): batch B5 (Group 14 public-safety) tables live in
// ./layers_batch5 (new file). That module imports layers only as types,
// so no runtime cycle.
import type { Batch5LayerId } from "./layers_batch5";
import {
  BATCH5_DECAY,
  BATCH5_DEFS,
  BATCH5_TAGS,
  bonusSpecForBatch5,
} from "./layers_batch5";
// G03-HOOK(#151): batch G03 (Group 3 cadastre-A drainage proxy) tables
// live in ./layers_group03 (new file). That module imports layers only
// as types, so no runtime cycle.
import type { Group03LayerId } from "./layers_group03";
import {
  GROUP03_DECAY,
  GROUP03_LAYERS,
  GROUP03_TAGS,
  bonusSpecForGroup03,
} from "./layers_group03";
// G08A-HOOK (#167): batch G08A (Group 8 flood/climate A: p69 wildfire
// proxy; p46/p112/p117 documented no-map) tables live in
// ./layers_group08a (new file). That module imports layers only as
// types, so no runtime cycle.
import type { G08ALayerId } from "./layers_group08a";
import {
  G08A_DECAY_KM,
  G08A_LAYERS,
  G08A_TAGS,
  bonusSpecForGroup08A,
} from "./layers_group08a";
// G03D-HOOK(#154): batch G03D (Group 3 cadastre-D moorage + shoredist)
// tables live in ./layers_group03d (new file). That module imports
// layers only as types, so no runtime cycle.
import type { Group03DLayerId } from "./layers_group03d";
import {
  GROUP03D_DECAY,
  GROUP03D_LAYERS,
  GROUP03D_TAGS,
  bonusSpecForGroup03D,
} from "./layers_group03d";
// G08D-HOOK(#170): batch G08D (Group 8 flood/climate-D vernalpool)
// tables live in ./layers_group08d (new file). That module imports
// layers only as types, so no runtime cycle.
import type { G08DLayerId } from "./layers_group08d";
import {
  G08D_DECAY_KM,
  G08D_LAYERS,
  G08D_TAGS,
  g08dBonusSpecFor,
  isG08DLayerId,
} from "./layers_group08d";
// G08C-HOOK(#169): batch G08C (Group 8 flood/climate-C surgeroad +
// slidebuf) tables live in ./layers_group08c (new file). That module
// imports layers only as types, so no runtime cycle.
import type { Group08CLayerId } from "./layers_group08c";
import {
  GROUP08C_DECAY,
  GROUP08C_LAYERS,
  GROUP08C_TAGS,
  bonusSpecForGroup08C,
} from "./layers_group08c";
// G08B-HOOK(#168): batch G08B (Group 8 flood/climate-B windtunnel +
// saltspray) tables live in ./layers_group08b (new file). That module
// imports layers only as types, so no runtime cycle.
import type { Group08BLayerId } from "./layers_group08b";
import {
  GROUP08B_DECAY,
  GROUP08B_LAYERS,
  GROUP08B_TAGS,
  bonusSpecForGroup08B,
} from "./layers_group08b";
// G05B-HOOK(#162): batch G05B (Group 5 plans-B gardens + buildout)
// tables live in ./layers_group05b (new file). That module imports
// layers only as types, so no runtime cycle.
import type { Group05BLayerId } from "./layers_group05b";
import {
  GROUP05B_DECAY,
  GROUP05B_LAYERS,
  GROUP05B_TAGS,
  bonusSpecForGroup05B,
} from "./layers_group05b";
// G05D-HOOK(#164): batch G05D (Group 5 plans-D strsat) tables live in
// ./layers_group05d (new file). That module imports layers only as
// types, so no runtime cycle.
import type { Group05DLayerId } from "./layers_group05d";
import {
  GROUP05D_DECAY,
  GROUP05D_LAYERS,
  GROUP05D_TAGS,
  bonusSpecForGroup05D,
  isGroup05DAvoidLayer,
} from "./layers_group05d";
// G05A-HOOK(#161): batch G05A (Group 5 plans-A ehitus + korterstock)
// tables live in ./layers_group05a (new file). That module imports
// layers only as types, so no runtime cycle.
import type { Group05ALayerId } from "./layers_group05a";
import {
  GROUP05A_DECAY,
  GROUP05A_LAYERS,
  GROUP05A_TAGS,
  bonusSpecForGroup05A,
} from "./layers_group05a";
// G05C-HOOK(#163): batch G05C (Group 5 plans-C commbleed + windsolar +
// viewshed; p221/p222 documented no-map) tables live in
// ./layers_group05c (new file). That module imports layers only as
// types, so no runtime cycle.
import type { Group05CLayerId } from "./layers_group05c";
import {
  GROUP05C_DECAY,
  GROUP05C_LAYERS,
  GROUP05C_TAGS,
  bonusSpecForGroup05C,
} from "./layers_group05c";
// G05E-HOOK(#165): batch G05E (Group 5 plans-E equestrian;
// p365/p382/p384/p387 documented no-map) tables live in
// ./layers_group05e (new file). That module imports layers only as
// types, so no runtime cycle.
import type { Group05ELayerId } from "./layers_group05e";
import {
  GROUP05E_DECAY,
  GROUP05E_LAYERS,
  GROUP05E_TAGS,
  bonusSpecForGroup05E,
} from "./layers_group05e";
// G05F-HOOK(#166): batch G05F (Group 5 plans-F upcycle; p389
// documented no-map) tables live in ./layers_group05f (new file).
// That module imports layers only as types, so no runtime cycle.
import type { Group05FLayerId } from "./layers_group05f";
import {
  GROUP05F_DECAY,
  GROUP05F_LAYERS,
  GROUP05F_TAGS,
  bonusSpecForGroup05F,
} from "./layers_group05f";
// G10R-HOOK (#171): batch G10R (Group 10 utilities-rest skyview p215;
// p491 documented no-map) tables live in ./layers_group10rest (new
// file). That module imports layers only as types, so no runtime cycle.
import type { Group10RestLayerId } from "./layers_group10rest";
import {
  GROUP10REST_DECAY,
  GROUP10REST_LAYERS,
  GROUP10REST_TAGS,
  bonusSpecForGroup10Rest,
} from "./layers_group10rest";
// G18A-HOOK(#172): batch G18A (Group 18 rest-A dayopen + glassglare;
// p100/p231/p287 documented no-map) tables live in
// ./layers_group18resta (new file). That module imports layers only as
// types, so no runtime cycle.
import type { Group18ARestALayerId } from "./layers_group18resta";
import {
  GROUP18ARESTA_DECAY,
  GROUP18ARESTA_LAYERS,
  GROUP18ARESTA_TAGS,
  bonusSpecForGroup18ARestA,
} from "./layers_group18resta";
// G18B-HOOK(#173): batch G18B (Group 18 rest-B fishbowl + mossrisk +
// daylight; p394/p403 documented no-map) tables live in
// ./layers_group18restb (new file). That module imports layers only as
// types, so no runtime cycle.
import type { Group18BLayerId } from "./layers_group18restb";
import {
  GROUP18B_DECAY,
  GROUP18B_LAYERS,
  GROUP18B_TAGS,
  bonusSpecForGroup18B,
} from "./layers_group18restb";
// G17A-HOOK(#177): batch G17A (Group 17 municipal-services-A compost +
// gritbin + leafdrop; p60/p347 documented no-map) tables live in
// ./layers_group17a (new file). That module imports layers only as
// types, so no runtime cycle.
import type { Group17ALayerId } from "./layers_group17a";
import {
  GROUP17A_DECAY,
  GROUP17A_LAYERS,
  GROUP17A_TAGS,
  bonusSpecForGroup17A,
} from "./layers_group17a";
// G17B-HOOK(#178): batch G17B (Group 17 municipal-services-B lawncare;
// p463/p464/p465 documented no-map) tables live in
// ./layers_group17b (new file). That module imports layers only as
// types, so no runtime cycle.
import type { Group17BLayerId } from "./layers_group17b";
import {
  GROUP17B_DECAY,
  GROUP17B_LAYERS,
  GROUP17B_TAGS,
  bonusSpecForGroup17B,
} from "./layers_group17b";
// G17R-HOOK(#196): batch G17R (Group 17 HOA-rest privroad p245;
// p4/p49/p142/p145/p152/p167/p246/p247/p278/p368/p427 documented
// no-map) tables live in ./layers_group17rest (new file). That
// module imports layers only as types, so no runtime cycle.
import type { Group17RestLayerId } from "./layers_group17rest";
import {
  GROUP17REST_DECAY,
  GROUP17REST_LAYERS,
  GROUP17REST_TAGS,
  bonusSpecForGroup17Rest,
} from "./layers_group17rest";
// G11D-HOOK(#135): batch G11D (Group 11 leftovers B: p346/p470/p419/p466;
// p317 is a documented no-map) tables live in ./layers_group11d (new
// file). That module imports layers only as types, so no runtime cycle.
import {
  G11D_DECAY,
  G11D_LAYERS,
  G11D_TAGS,
  g11dBonusSpecFor,
  isG11DLayerId,
  type G11DLayerId,
} from "./layers_group11d";
// G07D-HOOK(#143): batch G07D (Group 7 env-health D) tables live in
// ./layers_group07d (new file). That module imports layers only as
// types, so no runtime cycle.
import {
  G07D_DECAY_KM,
  G07D_LAYERS,
  G07D_TAGS,
  g07dBonusSpecFor,
  isG07DLayerId,
  type G07DLayerId,
} from "./layers_group07d";
// G07C-HOOK(#142): batch G07C (Group 7 env-health C: p257 vector-habitat
// proxy; p260/p316/p401/p402 documented no-map) tables live in
// ./layers_group07c (new file, no imports from here — no runtime cycle).
import {
  G07C_DECAY_KM,
  G07C_LAYERS,
  G07C_TAGS,
  g07cBonusSpec,
  isG07CLayerId,
  type G07CLayerId,
} from "./layers_group07c";
// G06B-HOOK (#139): Group 6 leftover tables live in ./layers_group06b
// (new file). That module imports layers only as types, so no cycle.
import type { Group06BLayerId } from "./layers_group06b";
import {
  GROUP06B_DECAY,
  GROUP06B_DEFS,
  GROUP06B_TAGS,
  bonusSpecForGroup06B,
  isGroup06BAvoidLayer,
} from "./layers_group06b";
// G11C-HOOK(#134): batch G11C (Group 11 leftovers A) tables live in
// ./layers_group11c (new file). That module imports layers only as types,
// so no runtime cycle.
import type { Group11CLayerId } from "./layers_group11c";
import {
  G11C_DECAY,
  G11C_DEFS,
  G11C_TAGS,
  bonusSpecForGroup11C,
} from "./layers_group11c";
// B6-HOOK(#133): batch B6 (mobility/access leftovers: p220/p270/p386)
// tables live in ./layers_batch6 (new file). That module imports layers
// only as types, so no runtime cycle.
import type { Batch6LayerId } from "./layers_batch6";
import {
  BATCH6_DECAY,
  BATCH6_DEFS,
  BATCH6_TAGS,
  bonusSpecForBatch6,
} from "./layers_batch6";
// G02B-HOOK(#137): batch G02B (Group 2 EHR batch B, p196 lift proxy)
// tables live in ./layers_group02b (new file). That module imports
// layers only as types, so no runtime cycle.
import type { Group02bLayerId } from "./layers_group02b";
import {
  G02B_DECAY,
  G02B_DEFS,
  G02B_TAGS,
  bonusSpecForGroup02b,
} from "./layers_group02b";
// G02-HOOK(#136): Group 2 EHR batch-A verdicts live in ./layers_group02
// (new file, five documented no-map verdicts). That module imports
// nothing, so no runtime cycle.
import { GROUP02_UNMAPPED_PARAMS } from "./layers_group02";
// G06-HOOK (#138): Group 6 heritage tables live in ./layers_group06
// (new file). That module imports layers only as types, so no cycle.
import type { Group06LayerId } from "./layers_group06";
import {
  GROUP06_DECAY,
  GROUP06_DEFS,
  GROUP06_TAGS,
  bonusSpecForGroup06,
} from "./layers_group06";
// B10C-HOOK (#230): batch B10C (Group 10 utilities: p53 water + p54
// waste + p51 fiber/mobile) tables live in ./layers_batch10c (cherry-
// picked from local-wip-savepoint, #121). That module imports layers
// only as types, so no runtime cycle.
import type { Batch10CLayerId } from "./layers_batch10c";
import {
  BATCH10C_DECAY,
  BATCH10C_DEFS,
  BATCH10C_TAGS,
  bonusSpecForBatch10C,
} from "./layers_batch10c";
// OSMDAILY-HOOK (#482): OSM daily-life overlay (P4-027/032/044/045/049/061
// proxies: dailyshop + activity + herd + thirdplace + taxidoor +
// lastshop) tables live in ./layers_osmdaily (new file). That module
// imports layers only as types, so no runtime cycle.
import type { OsmdailyLayerId } from "./layers_osmdaily";
import {
  OSMDAILY_DECAY,
  OSMDAILY_DEFS,
  OSMDAILY_TAGS,
  bonusSpecForOsmdaily,
} from "./layers_osmdaily";
// GTFS-HOOK (#483): GTFS stop overlay (p15, measured-only point set)
// tables live in ./layers_gtfsstops (new file). That module imports
// layers only as types, so no runtime cycle.
import type { GtfsstopsLayerId } from "./layers_gtfsstops";
import {
  GTFSSTOPS_DECAY,
  GTFSSTOPS_DEFS,
  GTFSSTOPS_TAGS,
  bonusSpecForGtfsstops,
} from "./layers_gtfsstops";
// BUSMESH-HOOK (#769): transfer-node tables live in ./layers_busmesh
// (p15 third leg: transfer richness). That module imports layers only
// as types, so no runtime cycle.
import type { BusmeshLayerId } from "./layers_busmesh";
import {
  BUSMESH_DECAY,
  BUSMESH_DEFS,
  BUSMESH_TAGS,
  bonusSpecForBusmesh,
} from "./layers_busmesh";
// SHED-HOOK (#763): shed tables live in ./layers_p4_tomtom_sheds
// (P4-sõiduulatus polygons, operator cache). That module imports
// layers only as types, so no runtime cycle.
import type { ShedLayerId } from "./layers_p4_tomtom_sheds";
import {
  SHED_DECAY,
  SHED_LAYER_DEFS,
  SHED_TAGS,
  bonusSpecForSheds,
} from "./layers_p4_tomtom_sheds";
// DATEX-HOOK (#763): DATEX tables live in ./layers_datex (pole live
// tables, markers only). That module imports layers only as types,
// so no runtime cycle.
import type { DatexLayerId } from "./layers_datex";
import {
  DATEX_DECAY,
  DATEX_DEFS,
  DATEX_TAGS,
  bonusSpecForDatex,
} from "./layers_datex";
// INCIDENTS-HOOK (#763): incidents tables live in
// ./layers_p4_incidents (operator 6h cache, markers only). That module
// imports layers only as types, so no runtime cycle.
import type { IncidentsLayerId } from "./layers_p4_incidents";
import {
  INCIDENTS_DECAY,
  INCIDENTS_DEFS,
  INCIDENTS_TAGS,
  bonusSpecForIncidents,
} from "./layers_p4_incidents";
// RSAFE-HOOK (#481): road-safety tables live in ./layers_roadsafety
// (P4-012 crossing/calming proxy). That module imports layers only as
// types, so no runtime cycle.
import type { RsafeLayerId } from "./layers_roadsafety";
import {
  RSAFE_DECAY,
  RSAFE_DEFS,
  RSAFE_TAGS,
  bonusSpecForRsafe,
} from "./layers_roadsafety";
// ACCBLACK-HOOK (#490): accident-blackspot tables live in
// ./layers_accblack (P4-012 measured slice, empty-on-purpose). That
// module imports layers only as types, so no runtime cycle.
import type { AccBlackLayerId } from "./layers_accblack";
import {
  ACCBLACK_DECAY,
  ACCBLACK_DEFS,
  ACCBLACK_TAGS,
  bonusSpecForAccBlack,
  isAccBlackLayerId,
} from "./layers_accblack";
// P4-031-HOOK (#484): senscom DIY-air overlay (P4-031 slice) tables live
// in ./layers_p4_senscom (new file). That module imports layers only as
// types, so no runtime cycle.
import type { SenscomLayerId } from "./layers_p4_senscom";
import {
  SENSCOM_DECAY_KM,
  SENSCOM_LAYERS,
  SENSCOM_TAGS,
  isSenscomLayerId,
  senscomBonusSpecFor,
} from "./layers_p4_senscom";
// STATKOV-HOOK (#485): Statamet per-KOV choropleth tables live in
// ./layers_statkov (RVR02/EH44U/RR300 2025 exact KOV fills). That module
// imports layers only as types, so no runtime cycle.
import type { StatKovLayerId } from "./layers_statkov";
import {
  STATKOV_DECAY,
  STATKOV_DEFS,
  STATKOV_TAGS,
  bonusSpecForStatKov,
} from "./layers_statkov";
// P4PARK-HOOK (#479): P4 OSM parking tables live in ./layers_p4_parking
// (P4-013 bays+lots count proxy). That module imports layers only as
// types, so no runtime cycle.
import type { P4ParkingLayerId } from "./layers_p4_parking";
import {
  P4PARK_DECAY,
  P4PARK_DEFS,
  P4PARK_TAGS,
  bonusSpecForP4Parking,
} from "./layers_p4_parking";
// CARFRICTION-HOOK (#829): car-friction tables live in
// ./layers_p4_carfriction (OSM motor-vehicle restrictions,
// sparse-kind inverted count). That module imports layers only as
// types, so no runtime cycle.
import type { CarfrictionLayerId } from "./layers_p4_carfriction";
import {
  CARFRICTION_DECAY,
  CARFRICTION_DEFS,
  CARFRICTION_TAGS,
  bonusSpecForCarfriction,
  carfrictionAt,
  isCarfrictionLayerId,
} from "./layers_p4_carfriction";
// MARUKOV-HOOK (#486): MARU per-KOV market choropleth tables live in
// ./layers_maru (p41/p149/p43/p484 exact KOV fills; p421 refused).
// That module imports layers only as types, so no runtime cycle.
import type { MaruKovLayerId } from "./layers_maru";
import {
  MARUKOV_DECAY,
  MARUKOV_DEFS,
  MARUKOV_TAGS,
  bonusSpecForMaruKov,
} from "./layers_maru";
// FLOOD-HOOK (#487): flood-zone tables live in ./layers_flood
// (p112 KAUR zone-membership choropleth, polygons only). That module
// imports layers only as types, so no runtime cycle.
import type { FloodLayerId } from "./layers_flood";
import {
  FLOOD_DECAY,
  FLOOD_DEFS,
  FLOOD_TAGS,
  bonusSpecForFlood,
} from "./layers_flood";
// P4OSM-HOOK (#480): P4 OSM walkability + darkness (P4-029 blockwalk +
// P4-035 darkness) tables live in ./layers_p4osm. That module imports
// layers only as types, so no runtime cycle.
import type { P4OSMLayerId } from "./layers_p4osm";
import {
  P4OSM_DECAY,
  P4OSM_LAYERS,
  P4OSM_TAGS,
  bonusSpecForP4OSM,
} from "./layers_p4osm";
// OOKLA-HOOK (#489): Ookla quarterly-tile overlay (P4-009 fixed/mobile
// download bands) tables live in ./layers_p4_ookla (new file). That
// module imports layers only as types, so no runtime cycle.
import type { OoklaLayerId } from "./layers_p4_ookla";
import {
  OOKLA_DECAY_KM,
  OOKLA_LAYERS,
  OOKLA_TAGS,
  isOoklaLayerId,
  ooklaBonusSpecFor,
  ooklaTileAt,
} from "./layers_p4_ookla";

// MAAPARCEL-HOOK (#491): kataster parcel tables live in
// ./layers_maaparcel (p364 omandivorm-class choropleth, polygons only).
// That module imports layers only as types, so no runtime cycle.
import type { MaaParcelLayerId } from "./layers_maaparcel";
import {
  MAAPARCEL_DECAY,
  MAAPARCEL_DEFS,
  MAAPARCEL_TAGS,
  bonusSpecForMaaParcel,
  isPolygonOnlyMaaLayer,
} from "./layers_maaparcel";

// EELIS-HOOK (#488): EELIS nature-polygon tables live in
// ./layers_eelis (kr_kaitseala/niidud/kaadamisalad zone-membership
// choropleths, polygons only). That module imports layers only as
// types, so no runtime cycle.
import type { EelisLayerId } from "./layers_eelis";
import {
  EELIS_DECAY,
  EELIS_DEFS,
  EELIS_TAGS,
  bonusSpecForEelis,
} from "./layers_eelis";

// PLANKTPR-HOOK (#492): PLANK/TPR designated-use polygon tables live in
// ./layers_planktpr (p47 exact per-parcel fills). That module imports
// layers only as types, so no runtime cycle.
import type { PlanktprLayerId } from "./layers_planktpr";
import {
  PLANKTPR_DECAY,
  PLANKTPR_DEFS,
  PLANKTPR_TAGS,
  bonusSpecForPlanktpr,
} from "./layers_planktpr";
// TERVISE-HOOK (#494): Terviseamet bathing-water tables live in
// ./layers_tervise. That module imports layers only as types, so no
// runtime cycle.
import type { TerviseLayerId } from "./layers_tervise";
import {
  TERVISE_DECAY,
  TERVISE_LAYERS,
  TERVISE_TAGS,
  isTerviseLayerId,
  terviseBonusSpecFor,
} from "./layers_tervise";
// ASUMEDIA-HOOK (#495): own-snapshot per-asum median tables live in
// ./layers_asumedia (dated negative 2026-09-14, empty-on-purpose).
// That module imports layers only as types, so no runtime cycle.
import type { AsumediaLayerId } from "./layers_asumedia";
import {
  ASUMEDIA_DECAY,
  ASUMEDIA_DEFS,
  ASUMEDIA_TAGS,
  bonusSpecForAsumedia,
} from "./layers_asumedia";
// PAASTE-HOOK (#493): Päästeamet komando tables live in ./layers_paaste
// (P4-012 station half, honest-empty — no machine feed). That module
// imports layers only as types, so no runtime cycle.
// SPORT-HOOK (#607): sport-venue tables live in ./layers_p4_sport
// (P4-048 pool/hall/field slices, register sidecar). That module
// imports layers only as types, so no runtime cycle.
import type { SportLayerId } from "./layers_p4_sport";
import {
  SPORT_DECAY,
  SPORT_LAYERS,
  SPORT_TAGS,
  isSportLayerId,
  sportBonusSpecFor,
} from "./layers_p4_sport";
// EHIS-HOOK (#608): measured-school tables live in ./layers_p4_ehis
// (P4-011 school/kindergarten/hobby slices, register sidecar). That
// module imports layers only as types, so no runtime cycle.
import type { EhisLayerId } from "./layers_p4_ehis";
import {
  EHIS_DECAY,
  EHIS_LAYERS,
  EHIS_TAGS,
  ehisBonusSpecFor,
  isEhisLayerId,
} from "./layers_p4_ehis";
// OHUSEIRE-HOOK (#610): official air-station tables live in
// ./layers_p4_ohuseire (P4-031 thin station dots, register sidecar).
// That module imports layers only as types, so no runtime cycle.
import type { OhuseireLayerId } from "./layers_p4_ohuseire";
import {
  isOhuseireLayerId,
  OHUSEIRE_DECAY,
  OHUSEIRE_LAYERS,
  OHUSEIRE_TAGS,
  ohuseireBonusSpecFor,
} from "./layers_p4_ohuseire";
// POI-HOOK (#612): long-tail tables live in ./layers_p4_poi
// (library/post/pharmacy slices, register sidecar). That module
// imports layers only as types, so no runtime cycle.
import type { PoiLayerId } from "./layers_p4_poi";
import {
  isPoiLayerId,
  POI_DECAY,
  POI_LAYERS,
  POI_TAGS,
  poiBonusSpecFor,
} from "./layers_p4_poi";
// MEDRE-HOOK (#609): primary-care tables live in ./layers_p4_medre
// (P4-011 gp/clinic slices, Step-1 honest-empty sidecar). That module
// imports layers only as types, so no runtime cycle.
import type { MedreLayerId } from "./layers_p4_medre";
import {
  MEDRE_DECAY,
  MEDRE_LAYERS,
  MEDRE_TAGS,
  isMedreLayerId,
  medreBonusSpecFor,
} from "./layers_p4_medre";
// KLIIMA-HOOK (#611): climate-normals cell tables live in
// ./layers_kliima (frost/wet slices, harvested normals). That module
// imports layers only as types, so no runtime cycle.
import type { KliimaLayerId } from "./layers_kliima";
import {
  KLIIMA_DECAY,
  KLIIMA_LAYERS,
  KLIIMA_TAGS,
  isKliimaLayerId,
  kliimaBonusSpecFor,
} from "./layers_kliima";
// SEVESO-HOOK (#613): danger-polygon tables live in ./layers_p4_seveso
// (Päästeamet ohualad, polygons only). That module imports layers only
// as types, so no runtime cycle.
import type { SevesoLayerId } from "./layers_p4_seveso";
import {
  SEVESO_DECAY,
  SEVESO_DEFS,
  SEVESO_TAGS,
  bonusSpecForSeveso,
  isSevesoPolygonOnlyLayer,
} from "./layers_p4_seveso";
// STATELAND-HOOK (#615): state/auction polygon tables live in
// ./layers_p4_stateland (KATRI + maaoksjon, polygons only). That module
// imports layers only as types, so no runtime cycle.
import type { StatelandLayerId } from "./layers_p4_stateland";
import {
  STATELAND_DECAY,
  STATELAND_DEFS,
  STATELAND_TAGS,
  bonusSpecForStateland,
  isStatelandPolygonOnlyLayer,
} from "./layers_p4_stateland";
// QUARRY-HOOK (#614): extraction/exploration polygon tables live in
// ./layers_p4_quarry (Maa-amet permits, polygons only). That module
// imports layers only as types, so no runtime cycle.
import type { QuarryLayerId } from "./layers_p4_quarry";
import {
  QUARRY_DECAY,
  QUARRY_DEFS,
  QUARRY_TAGS,
  bonusSpecForQuarry,
  isQuarryPolygonOnlyLayer,
} from "./layers_p4_quarry";
// DRAINAGE-HOOK (#616): network/outflow shape tables live in
// ./layers_p4_maaparandus (maaparandus GIS, polygons only). That module
// imports layers only as types, so no runtime cycle.
import type { MaaparandusLayerId } from "./layers_p4_maaparandus";
import {
  MAAPARANDUS_DECAY,
  MAAPARANDUS_DEFS,
  MAAPARANDUS_TAGS,
  bonusSpecForMaaparandus,
  isMaaparandusPolygonOnlyLayer,
} from "./layers_p4_maaparandus";
// SOIL-HOOK (#617): soil contour tables live in ./layers_p4_soil
// (Maa-amet mullastiku kaart, polygons only, viewport proxy). That
// module imports layers only as types, so no runtime cycle.
import type { SoilLayerId } from "./layers_p4_soil";
import {
  SOIL_DECAY,
  SOIL_DEFS,
  SOIL_TAGS,
  bonusSpecForSoil,
  isSoilPolygonOnlyLayer,
} from "./layers_p4_soil";
// ETAK-HOOK (#618): etak contour tables live in ./layers_p4_etak
// (ETAK maakate/hüdro, polygons only, viewport proxy). That module
// imports layers only as types, so no runtime cycle.
import type { EtakLayerId } from "./layers_p4_etak";
import {
  ETAK_DECAY,
  ETAK_DEFS,
  ETAK_TAGS,
  bonusSpecForEtak,
  isEtakPolygonOnlyLayer,
} from "./layers_p4_etak";
// RELIEF-HOOK (#619): relief tint tables live in ./layers_p4_relief
// (DTM hypsometric tint, taste-only, grid sidecar). That module
// imports layers only as types, so no runtime cycle.
import type { ReliefLayerId } from "./layers_p4_relief";
import {
  RELIEF_DECAY,
  RELIEF_DEFS,
  RELIEF_TAGS,
  bonusSpecForRelief,
  isReliefTasteOnlyLayer,
} from "./layers_p4_relief";
// CANOPY-HOOK (#620): canopy tint tables live in ./layers_p4_canopy
// (CHM class tint, taste-only, grid sidecar). That module imports
// layers only as types, so no runtime cycle.
import type { CanopyLayerId } from "./layers_p4_canopy";
import {
  CANOPY_DECAY,
  CANOPY_DEFS,
  CANOPY_TAGS,
  bonusSpecForCanopy,
  isCanopyTasteOnlyLayer,
} from "./layers_p4_canopy";
// BUILDINGS-HOOK (#621): buildings tint tables live in
// ./layers_p4_buildings (LoD1 height tint, taste-only, grid sidecar).
// That module imports layers only as types, so no runtime cycle.
import type { BuildingsLayerId } from "./layers_p4_buildings";
import {
  BUILDINGS_DECAY,
  BUILDINGS_DEFS,
  BUILDINGS_TAGS,
  bonusSpecForBuildings,
  isBuildingsTasteOnlyLayer,
} from "./layers_p4_buildings";
// DENSITY-HOOK (#622): density square tables live in
// ./layers_p4_density (INSPIRE PD 1 km taste-only choropleth, areas
// sidecar). That module imports layers only as types, so no runtime
// cycle.
import type { DensityLayerId } from "./layers_p4_density";
import {
  DENSITY_DECAY,
  DENSITY_DEFS,
  DENSITY_TAGS,
  bonusSpecForDensity,
  isDensityTasteOnlyLayer,
} from "./layers_p4_density";
// FOREST-HOOK (#624): forest polygon tables live in
// ./layers_p4_forest (metsamuutused detected-change bands,
// polygons-only, areas sidecar). That module imports layers only as
// types, so no runtime cycle.
import type { ForestLayerId } from "./layers_p4_forest";
import {
  FOREST_DECAY,
  FOREST_DEFS,
  FOREST_TAGS,
  bonusSpecForForest,
  isForestPolygonOnlyLayer,
} from "./layers_p4_forest";
// NOISE-HOOK (#625): noise band tables live in
// ./layers_p4_noise (myrakaart Lden/Lnight bands,
// polygons-only, areas sidecar). That module imports layers only as
// types, so no runtime cycle.
import type { NoiseLayerId } from "./layers_p4_noise";
import {
  NOISE_DECAY,
  NOISE_DEFS,
  NOISE_TAGS,
  bonusSpecForNoise,
  isNoisePolygonOnlyLayer,
} from "./layers_p4_noise";
// HARBOUR-HOOK (#627): harbour port/cell tables live in
// ./layers_p4_harbour (joined sadamaregister ports + AIS cells,
// points + fills). That module imports layers only as
// types, so no runtime cycle.
import type { HarbourLayerId } from "./layers_p4_harbour";
import {
  HARBOUR_DECAY,
  HARBOUR_DEFS,
  HARBOUR_TAGS,
  bonusSpecForHarbour,
  isHarbourLayerId,
} from "./layers_p4_harbour";
// KPO-HOOK (#626): kpo zone tables live in
// ./layers_p4_kpo (joined WFS restriction zones,
// polygons-only, areas sidecar). That module imports layers only as
// types, so no runtime cycle.
import type { KpoLayerId } from "./layers_p4_kpo";
import {
  KPO_DECAY,
  KPO_DEFS,
  KPO_TAGS,
  bonusSpecForKpo,
  isKpoPolygonOnlyLayer,
} from "./layers_p4_kpo";
// DELAY-HOOK (#629): delay band tables live in
// ./layers_p4_delay (harvested typical-delay corridor bands,
// polygons-only, areas sidecar). That module imports layers only as
// types, so no runtime cycle.
import type { DelayLayerId } from "./layers_p4_delay";
import {
  DELAY_DECAY,
  DELAY_DEFS,
  DELAY_TAGS,
  bonusSpecForDelay,
  isDelayPolygonOnlyLayer,
} from "./layers_p4_delay";
// FIXIT-HOOK (#623): report-pin tables live in ./layers_p4_fixit
// (fixit markers, register sidecar). That module imports layers only
// as types, so no runtime cycle.
import type { FixitLayerId } from "./layers_p4_fixit";
import {
  FIXIT_DECAY,
  FIXIT_LAYERS,
  FIXIT_TAGS,
  fixitBonusSpecFor,
  isFixitLayerId,
} from "./layers_p4_fixit";
// SILLY-HOOK (#711): silly-bundle tables live in ./layers_p4_silly
// (twelve markers-only pins layers, held OSM extract). That module
// imports layers only as types, so no runtime cycle.
import type { SillyLayerId } from "./layers_p4_silly";
import {
  SILLY_DECAY,
  SILLY_LAYERS,
  SILLY_TAGS,
  isSillyLayerId,
  sillyBonusSpecFor,
} from "./layers_p4_silly";
import type { PaasteLayerId } from "./layers_paaste";
import {
  PAASTE_DECAY,
  PAASTE_LAYERS,
  PAASTE_TAGS,
  isPaasteLayerId,
  paasteBonusSpecFor,
} from "./layers_paaste";
// GBFS-HOOK (#688): micromobility bike-share tables live in
// ./layers_p4_gbfs (P4-GBFS station leg, honest-empty — no keyless
// feed). That module imports layers only as types, so no runtime
// cycle.
import type { GbfsLayerId } from "./layers_p4_gbfs";
import {
  GBFS_DECAY,
  GBFS_LAYERS,
  GBFS_TAGS,
  gbfsBonusSpecFor,
  isGbfsLayerId,
} from "./layers_p4_gbfs";
// SKIS-HOOK (#692): seasonal ski-track tables live in
// ./layers_p4_skis (P4-skis leisure pins, honest off-season empty —
// no machine feed). That module imports layers only as types, so no
// runtime cycle.
import type { SkisLayerId } from "./layers_p4_skis";
import {
  SKIS_DECAY,
  SKIS_LAYERS,
  SKIS_TAGS,
  isSkisLayerId,
  skisBonusSpecFor,
} from "./layers_p4_skis";
// HARNO-HOOK (#687): Harno school-quality tables live in
// ./layers_p4_harno (P4-harno quality leg, honest-empty — no annual
// snapshot). That module imports layers only as types, so no runtime
// cycle.
import type { HarnoLayerId } from "./layers_p4_harno";
import {
  HARNO_DECAY,
  HARNO_LAYERS,
  HARNO_TAGS,
  harnoBonusSpecFor,
  isHarnoLayerId,
} from "./layers_p4_harno";
// VIIRS-HOOK (#719): Black Marble brightness-proxy tables live in
// ./layers_p4_viirs (P4-035 proxy leg, 96 sampled cells). That module
// imports layers only as types, so no runtime cycle.
import type { ViirsLayerId } from "./layers_p4_viirs";
import {
  VIIRS_DECAY,
  VIIRS_LAYERS,
  VIIRS_TAGS,
  isViirsLayerId,
  viirsBonusSpecFor,
} from "./layers_p4_viirs";
// OUTAGE-HOOK (#729): live-outage tables live in
// ./layers_p4_outage (P4-009 power leg, city-grain latest-observed
// point). That module imports layers only as types, so no runtime
// cycle.
import type { OutageLayerId } from "./layers_p4_outage";
import {
  OUTAGE_DECAY,
  OUTAGE_LAYERS,
  OUTAGE_TAGS,
  isOutageLayerId,
  outageBonusSpecFor,
} from "./layers_p4_outage";
// GENV-HOOK (#124): environmental-exposure proxy tables (p234 vibration,
// p408 lowspec, p445 flightcorr, p63 darksky, p181 coolisland) live in
// ./layers_genv (self-contained, no runtime cycle).
import {
  GENV_DECAY_KM,
  GENV_LAYERS,
  GENV_TAGS,
  genvBonusSpec,
  type GenvLayerId,
} from "./layers_genv";
// TRANSITCONN-HOOK: GTFS stop-graph connectivity + travel-speed layer
// lives in ./layers_transitconn (self-contained, no runtime cycle).
import {
  TRANSITCONN_DECAY_KM,
  TRANSITCONN_LAYERS,
  TRANSITCONN_TAGS,
  isTransitconnLayerId,
  transitconnBonusSpec,
  type TransitconnLayerId,
} from "./layers_transitconn";

export type LayerId =
  | "parks"
  | "transit"
  | "schools"
  | "walkability"
  | "pedinfra"
  | "cycling"
  | "grocery"
  | "healthcare"
  | B1LayerId // B1-HOOK(#98)
  // G07B-HOOK (#141): Group 7 env-health B ids (defined in ./layers_group07b).
  | G07BLayerId
  // G07D-HOOK (#143): Group 7 env-health D ids (defined in ./layers_group07d).
  | G07DLayerId
  // G07C-HOOK(#142): Group 7 env-health C id (defined in ./layers_group07c).
  | G07CLayerId
  // G07-HOOK (#140): Group 7 env-health ids (defined in ./layers_group07).
  | G07LayerId
  // B5-HOOK (#102): Group 14 public-safety ids (defined in ./layers_batch5).
  | Batch5LayerId
  // G11D-HOOK (#135): Group 11 leftover-B ids (./layers_group11d).
  | G11DLayerId
  // G06B-HOOK (#139): Group 6 leftover ids (defined in ./layers_group06b).
  | Group06BLayerId
  // G11C-HOOK (#134): Group 11 leftover-A ids (./layers_group11c).
  | Group11CLayerId
  // B6-HOOK (#133): mobility/access leftover ids (./layers_batch6).
  | Batch6LayerId
  // G06-HOOK (#138): Group 6 heritage id (defined in ./layers_group06).
  | Group06LayerId
  // G02B-HOOK (#137): Group 2 batch-B lift-proxy id (./layers_group02b).
  | Group02bLayerId
  // G03-HOOK (#151): Group 3 cadastre-A drainage id (./layers_group03).
  | Group03LayerId
  // G03D-HOOK (#154): Group 3 cadastre-D ids (./layers_group03d).
  | Group03DLayerId
  // G08A-HOOK (#167): Group 8 flood/climate A id (./layers_group08a).
  | G08ALayerId
  // G08D-HOOK (#170): Group 8 flood/climate-D id (./layers_group08d).
  | G08DLayerId
  // G08C-HOOK (#169): Group 8 flood/climate-C ids (./layers_group08c).
  | Group08CLayerId
  // G08B-HOOK (#168): Group 8 flood/climate-B ids (./layers_group08b).
  | Group08BLayerId
  // G05B-HOOK (#162): Group 5 plans-B ids (./layers_group05b).
  | Group05BLayerId
  // G05D-HOOK (#164): Group 5 plans-D id (./layers_group05d).
  | Group05DLayerId
  // G05A-HOOK (#161): Group 5 plans-A ids (./layers_group05a).
  | Group05ALayerId
  // G05C-HOOK (#163): Group 5 plans-C ids (./layers_group05c).
  | Group05CLayerId
  // G05E-HOOK (#165): Group 5 plans-E id (./layers_group05e).
  | Group05ELayerId
  // G05F-HOOK (#166): Group 5 plans-F id (./layers_group05f).
  | Group05FLayerId
  // G10R-HOOK (#171): Group 10 utilities-rest id (./layers_group10rest).
  | Group10RestLayerId
  // G18A-HOOK (#172): Group 18 rest-A ids (./layers_group18resta).
  | Group18ARestALayerId
  // G18B-HOOK (#173): Group 18 rest-B ids (./layers_group18restb).
  | Group18BLayerId
  // G17A-HOOK (#177): Group 17 municipal-services-A ids (./layers_group17a).
  | Group17ALayerId
  // G17B-HOOK (#178): Group 17 municipal-services-B id (./layers_group17b).
  | Group17BLayerId
  // G17R-HOOK (#196): Group 17 HOA-rest id (./layers_group17rest).
  | Group17RestLayerId
  // B10C-HOOK (#230): Group 10 utility ids (./layers_batch10c).
  | Batch10CLayerId
  // OSMDAILY-HOOK (#482): OSM daily-life ids (./layers_osmdaily).
  | OsmdailyLayerId
  // GTFS-HOOK (#483): GTFS stop overlay id (./layers_gtfsstops).
  | GtfsstopsLayerId
  // BUSMESH-HOOK (#769): transfer-node window ids (./layers_busmesh).
  | BusmeshLayerId
  // SHED-HOOK (#763): shed window ids (./layers_p4_tomtom_sheds).
  | ShedLayerId
  // DATEX-HOOK (#763): DATEX ids (./layers_datex).
  | DatexLayerId
  // INCIDENTS-HOOK (#763): incidents id (./layers_p4_incidents).
  | IncidentsLayerId
  // RSAFE-HOOK (#481): road-safety id (./layers_roadsafety, P4-012 proxy).
  | RsafeLayerId
  // ACCBLACK-HOOK (#490): accident-blackspot id (./layers_accblack,
  // P4-012 measured slice, empty-on-purpose).
  | AccBlackLayerId
  // P4-031-HOOK (#484): senscom DIY-air id (./layers_p4_senscom).
  | SenscomLayerId
  // STATKOV-HOOK (#485): Statamet per-KOV choropleth ids
  // (./layers_statkov).
  | StatKovLayerId
  // P4PARK-HOOK (#479): P4 OSM parking id (./layers_p4_parking).
  | P4ParkingLayerId
  // CARFRICTION-HOOK (#829): car-friction id
  // (./layers_p4_carfriction, sparse-kind restrictions).
  | CarfrictionLayerId
  // MARUKOV-HOOK (#486): MARU per-KOV market choropleth ids
  // (./layers_maru).
  | MaruKovLayerId
  // FLOOD-HOOK (#487): floodzone id (./layers_flood, p112 KAUR choropleth).
  | FloodLayerId
  // P4OSM-HOOK (#480): P4 OSM walkability + darkness ids (./layers_p4osm).
  | P4OSMLayerId
  // OOKLA-HOOK (#489): Ookla quarterly-tile ids
  // (./layers_p4_ookla).
  | OoklaLayerId
  // MAAPARCEL-HOOK (#491): maaparcel id (./layers_maaparcel, p364
  // kataster omandivorm-class choropleth).
  | MaaParcelLayerId
  // EELIS-HOOK (#488): EELIS nature-polygon ids (./layers_eelis,
  // kaitse/niit/raie zone-membership choropleths, polygons only).
  | EelisLayerId
  // PLANKTPR-HOOK (#492): designated-use polygon id
  // (./layers_planktpr, p47 exact fills).
  | PlanktprLayerId
  // TERVISE-HOOK (#494): Terviseamet bathing-water id (./layers_tervise).
  | TerviseLayerId
  // ASUMEDIA-HOOK (#495): own-snapshot per-asum median id
  // (./layers_asumedia, dated negative, empty-on-purpose).
  | AsumediaLayerId
  // PAASTE-HOOK (#493): komando overlay id (./layers_paaste, P4-012
  // station half, honest-empty).
  | PaasteLayerId
  // GBFS-HOOK (#688): bike-share overlay id (./layers_p4_gbfs,
  // P4-GBFS station leg, honest-empty).
  | GbfsLayerId
  // SKIS-HOOK (#692): ski-track overlay id (./layers_p4_skis,
  // P4-skis leisure pins, honest off-season empty).
  | SkisLayerId
  // HARNO-HOOK (#687): school-quality overlay id (./layers_p4_harno,
  // P4-harno quality leg, honest-empty).
  | HarnoLayerId
  // VIIRS-HOOK (#719): brightness-proxy overlay id
  // (./layers_p4_viirs, P4-035 proxy leg, 96 sampled cells).
  | ViirsLayerId
  // OUTAGE-HOOK (#729): live-outage overlay id
  // (./layers_p4_outage, P4-009 power leg, city-grain
  // latest-observed point).
  | OutageLayerId
  // SPORT-HOOK (#607): sport-venue slice ids (./layers_p4_sport,
  // P4-048 pool/hall/field).
  | SportLayerId
  // EHIS-HOOK (#608): measured-school slice ids (./layers_p4_ehis,
  // P4-011 school/kindergarten/hobby).
  | EhisLayerId
  // MEDRE-HOOK (#609): primary-care slice ids (./layers_p4_medre,
  // P4-011 gp/clinic, Step-1 honest-empty).
  | MedreLayerId
  // OHUSEIRE-HOOK (#610): official air-station id
  // (./layers_p4_ohuseire, P4-031 thin dots).
  | OhuseireLayerId
  // KLIIMA-HOOK (#611): climate-normals slice ids (./layers_kliima,
  // frost/wet, no parameters3 id).
  | KliimaLayerId
  // POI-HOOK (#612): long-tail slice ids (./layers_p4_poi,
  // library/post/pharmacy, no parameters3 id).
  | PoiLayerId
  // FIXIT-HOOK (#623): report-pin id (./layers_p4_fixit, markers
  // only, no parameters3 id).
  | FixitLayerId
  // SILLY-HOOK (#711): silly-bundle slice ids (./layers_p4_silly,
  // twelve markers-only pins, no parameters3 id).
  | SillyLayerId
  // STATELAND-HOOK (#615): state/auction polygon id
  // (./layers_p4_stateland, KATRI + maaoksjon, polygons only, no
  // parameters3 id).
  | StatelandLayerId
  // DRAINAGE-HOOK (#616): network/outflow shape id
  // (./layers_p4_maaparandus, maaparandus GIS, polygons only, no
  // parameters3 id).
  | MaaparandusLayerId
  // ETAK-HOOK (#618): etak contour id (./layers_p4_etak, ETAK
  // maakate/hüdro, polygons only, no parameters3 id).
  | EtakLayerId
  // SEVESO-HOOK (#613): danger-polygon id (./layers_p4_seveso,
  // Päästeamet ohualad, polygons only, no parameters3 id).
  | SevesoLayerId
  // QUARRY-HOOK (#614): extraction/exploration polygon id
  // (./layers_p4_quarry, Maa-amet permits, polygons only, no
  // parameters3 id).
  | QuarryLayerId
  // SOIL-HOOK (#617): soil contour id (./layers_p4_soil, Maa-amet
  // mullastiku kaart, polygons only, no parameters3 id).
  | SoilLayerId
  // RELIEF-HOOK (#619): relief tint id (./layers_p4_relief, DTM
  // hypsometric tint, taste-only, no parameters3 id).
  | ReliefLayerId
  // CANOPY-HOOK (#620): canopy tint id (./layers_p4_canopy, CHM
  // class tint, taste-only, no parameters3 id).
  | CanopyLayerId
  // BUILDINGS-HOOK (#621): buildings tint id (./layers_p4_buildings,
  // LoD1 height tint, taste-only, no parameters3 id).
  | BuildingsLayerId
  // DENSITY-HOOK (#622): density square id (./layers_p4_density,
  // INSPIRE PD 1 km choropleth, taste-only, no parameters3 id).
  | DensityLayerId
  // FOREST-HOOK (#624): forest polygon id (./layers_p4_forest,
  // metsamuutused detected-change bands, polygons-only, no
  // parameters3 id).
  | ForestLayerId
  // NOISE-HOOK (#625): noise band id (./layers_p4_noise,
  // myrakaart Lden/Lnight bands, polygons-only, no
  // parameters3 id).
  | NoiseLayerId
  // HARBOUR-HOOK (#627): harbour id (./layers_p4_harbour,
  // joined ports + AIS cells, points + fills, no
  // parameters3 id).
  | HarbourLayerId
  // KPO-HOOK (#626): kpo zone id (./layers_p4_kpo,
  // WFS restriction zones, polygons-only, no
  // parameters3 id).
  | KpoLayerId
  // DELAY-HOOK (#629): delay band ids (./layers_p4_delay,
  // harvested typical-delay corridors, polygons-only, no
  // parameters3 id).
  | DelayLayerId
  // GENV-HOOK (#124): environmental-exposure proxy ids (./layers_genv:
  // p234 vibration, p408 lowspec, p445 flightcorr, p63 darksky, p181 coolisland).
  | GenvLayerId
  // TRANSITCONN-HOOK: GTFS connectivity + travel-speed id (./layers_transitconn).
  | TransitconnLayerId;

export interface BBoxLike {
  minlon: number;
  minlat: number;
  maxlon: number;
  maxlat: number;
}

export interface LayerPoint {
  lat: number;
  lon: number;
  /** Allowlisted OSM tags (variety/mode scoring); absent when unknown. */
  tags?: Record<string, string>;
  /** Weekday departures for transit trips scoring; absent means unknown. */
  t?: number;
  /** Hectares for the "area" score (parks); absent means no area. */
  a?: number;
  /**
   * Coarse quality band for the "qbands" score (TERVISE-HOOK #494 —
   * Terviseamet bathing-water grade); absent means quality NULL.
   */
  q?: number;
}

/** Tag keys worth caching (small, bounded); names/addresses never leave. */
// B5-HOOK (#102): "emergency" keeps emergency=fire_hydrant tags (p315).
const TAG_ALLOWLIST = ["amenity", "leisure", "railway", "public_transport", "highway", "emergency",
  // G07C-HOOK(#142): vector-habitat points carry natural/landuse tags (p257).
  "natural", "landuse"];

/** Pick allowlisted string tags, or undefined when there are none. */
export function pickFeatureTags(tags: unknown): Record<string, string> | undefined {
  if (typeof tags !== "object" || tags === null) return undefined;
  const out: Record<string, string> = {};
  for (const k of TAG_ALLOWLIST) {
    const v = (tags as Record<string, unknown>)[k];
    if (typeof v === "string" && v.length > 0) out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

export interface LayerDef {
  id: LayerId;
  /** parameters3.md parameter numbers this layer implements. */
  paramIds: number[];
  /**
   * Non-parameters3 provenance tag for the layer button (P4-031-HOOK
   * #484: P4 buyer-param slices are not parameters3 ids — parameters3
   * p31 is "Structural integrity", so paramIds stays [] and this label
   * names the slice instead). Absent for parameters3 layers.
   * Non-parameters3 provenance tag for the layer button (P4OSM-HOOK
   * #480: P4 buyer-param slices are not parameters3 ids — P3 p29/p35
   * carry global verdict locks, so paramIds stays [] and this label
   * names the slice instead). Absent for parameters3 layers. Twin of
   * the #484 senscom wiring — dedupe on rebase, quiet-kind precedent.
   */
  paramLabel?: string;
  title: string;
  /** Legend text: what green means. */
  goodLabel: string;
  /** Legend text: what red means. */
  badLabel: string;
  /** Provenance shown next to the map. */
  source: string;
  /** Honestly-labeled demo points used only when live fetch fails. */
  fallbackPoints: LayerPoint[];
}

export interface LayerHex {
  h3: string;
  score_goodness: number;
  lon: number;
  lat: number;
}

/**
 * Layer-button tag: "(p19, p15)" for parameters3 layers, "(P4-031)" for
 * P4 buyer-param slices, "" for layers with neither (P4-031-HOOK #484 —
 * paramLabel, never a faked parameters3 id; OSMDAILY-HOOK #482 P4 layers
 * carry an empty paramIds and must render NO tag, not "(p)").
 * P4OSM-HOOK (#480): blockwalk + darkness ride paramLabel too
 * ("(P4-029)"/"(P4-035)"), deduped twin dropped on rebase per the
 * builder's own note.
 */
export function layerParamTag(def: LayerDef): string {
  if (def.paramLabel) return `(${def.paramLabel})`;
  if (def.paramIds.length === 0) return "";
  return `(p${def.paramIds.join(", p")})`;
}

/**
 * Distance (km) at which goodness decays to ~37%. Deliberately steep:
 * hubs must beat suburbs (a lone stop 200 m out reads amber, not green).
 * Shared by scoring and the map field — changing these retunes both.
 */
const DECAY_KM: Record<LayerId, number> = {
  // Calibrated 2026-09-12 from Tallinn score histograms (absolute 0..100):
  // each layer's median sits mid-ramp so streets discriminate instead of
  // blobbing. Transit and parks use walk-graph kernels, narrower because
  // true walks run longer than Euclidean crow-flies distance (and narrow
  // kernels keep big-park adjacency from averaging into background green).
  parks: 0.25,
  transit: 0.2,
  schools: 0.8,
  walkability: 0.2,
  pedinfra: 0.25,
  cycling: 0.3,
  grocery: 0.3,
  healthcare: 0.8,
  ...B1_DECAY, // B1-HOOK(#98)
  // G07B-HOOK (#141): env-health B radii (see layers_group07b.ts G07B_DECAY_KM).
  ...G07B_DECAY_KM,
  // G07D-HOOK (#143): env-health D radii (see layers_group07d.ts G07D_DECAY_KM).
  ...G07D_DECAY_KM,
  // G07C-HOOK(#142): env-health C radius (see layers_group07c.ts G07C_DECAY_KM).
  ...G07C_DECAY_KM,
  // G07-HOOK (#140): env-health radii (see layers_group07.ts G07_DECAY_KM).
  ...G07_DECAY_KM,
  // B5-HOOK (#102): Group 14 radii (see layers_batch5.ts BATCH5_DECAY).
  ...BATCH5_DECAY,
  // G11D-HOOK (#135): leftover-B radii (see layers_group11d.ts G11D_DECAY).
  ...G11D_DECAY,
  // G06B-HOOK (#139): Group 6 leftover radii (see layers_group06b.ts GROUP06B_DECAY).
  ...GROUP06B_DECAY,
  // G11C-HOOK (#134): Group 11 leftover-A radii (layers_group11c.ts G11C_DECAY).
  ...G11C_DECAY,
  // B6-HOOK (#133): mobility/access radii (see layers_batch6.ts BATCH6_DECAY).
  ...BATCH6_DECAY,
  // G06-HOOK (#138): Group 6 radius (see layers_group06.ts GROUP06_DECAY).
  ...GROUP06_DECAY,
  // G02B-HOOK (#137): lift-proxy radius (see layers_group02b.ts G02B_DECAY).
  ...G02B_DECAY,
  // G03-HOOK (#151): drainage radius (see layers_group03.ts GROUP03_DECAY).
  ...GROUP03_DECAY,
  // G03D-HOOK (#154): moorage + shoredist radii (see layers_group03d.ts GROUP03D_DECAY).
  ...GROUP03D_DECAY,
  // G08A-HOOK (#167): wildfire radius (see layers_group08a.ts G08A_DECAY_KM).
  ...G08A_DECAY_KM,
  // G08D-HOOK (#170): vernalpool radius (see layers_group08d.ts G08D_DECAY_KM).
  ...G08D_DECAY_KM,
  // G08C-HOOK (#169): surgeroad + slidebuf radii (see layers_group08c.ts GROUP08C_DECAY).
  ...GROUP08C_DECAY,
  // G08B-HOOK (#168): windtunnel + saltspray radii (see layers_group08b.ts GROUP08B_DECAY).
  ...GROUP08B_DECAY,
  // G05B-HOOK (#162): gardens + buildout radii (see layers_group05b.ts GROUP05B_DECAY).
  ...GROUP05B_DECAY,
  // G05D-HOOK (#164): strsat radius (see layers_group05d.ts GROUP05D_DECAY).
  ...GROUP05D_DECAY,
  // G05A-HOOK (#161): ehitus + korterstock radii (see layers_group05a.ts GROUP05A_DECAY).
  ...GROUP05A_DECAY,
  // G05C-HOOK (#163): commbleed + windsolar + viewshed radii (see layers_group05c.ts GROUP05C_DECAY).
  ...GROUP05C_DECAY,
  // G05E-HOOK (#165): equestrian radius (see layers_group05e.ts GROUP05E_DECAY).
  ...GROUP05E_DECAY,
  // G05F-HOOK (#166): upcycle radius (see layers_group05f.ts GROUP05F_DECAY).
  ...GROUP05F_DECAY,
  // G10R-HOOK (#171): skyview radius (see layers_group10rest.ts GROUP10REST_DECAY).
  ...GROUP10REST_DECAY,
  // G18A-HOOK (#172): dayopen + glassglare radii (see layers_group18resta.ts GROUP18ARESTA_DECAY).
  ...GROUP18ARESTA_DECAY,
  // G18B-HOOK (#173): fishbowl + mossrisk + daylight radii (see layers_group18restb.ts GROUP18B_DECAY).
  ...GROUP18B_DECAY,
  // G17A-HOOK (#177): compost + gritbin + leafdrop radii (see layers_group17a.ts GROUP17A_DECAY).
  ...GROUP17A_DECAY,
  // G17B-HOOK (#178): lawncare radius (see layers_group17b.ts GROUP17B_DECAY).
  ...GROUP17B_DECAY,
  // G17R-HOOK (#196): privroad radius (see layers_group17rest.ts GROUP17REST_DECAY).
  ...GROUP17REST_DECAY,
  // B10C-HOOK (#230): utility radii (see layers_batch10c.ts BATCH10C_DECAY).
  ...BATCH10C_DECAY,
  // OSMDAILY-HOOK (#482): daily-life radii (see layers_osmdaily.ts OSMDAILY_DECAY).
  ...OSMDAILY_DECAY,
  // GTFS-HOOK (#483): gtfsstops radius (see layers_gtfsstops.ts GTFSSTOPS_DECAY).
  ...GTFSSTOPS_DECAY,
  // BUSMESH-HOOK (#769): transfer-node radii (see layers_busmesh.ts BUSMESH_DECAY).
  ...BUSMESH_DECAY,
  // SHED-HOOK (#763): shed radii (see layers_p4_tomtom_sheds.ts SHED_DECAY).
  ...SHED_DECAY,
  // DATEX-HOOK (#763): DATEX radii (see layers_datex.ts DATEX_DECAY).
  ...DATEX_DECAY,
  // INCIDENTS-HOOK (#763): incidents radius (see layers_p4_incidents.ts INCIDENTS_DECAY).
  ...INCIDENTS_DECAY,
  // RSAFE-HOOK (#481): blackspot kernel radius (see layers_roadsafety.ts RSAFE_DECAY).
  ...RSAFE_DECAY,
  // ACCBLACK-HOOK (#490): blackspot window (see layers_accblack.ts ACCBLACK_DECAY).
  ...ACCBLACK_DECAY,
  // P4-031-HOOK (#484): senscom radius (see layers_p4_senscom.ts SENSCOM_DECAY_KM).
  ...SENSCOM_DECAY_KM,
  // STATKOV-HOOK (#485): choropleth fallback widths (see layers_statkov.ts).
  ...STATKOV_DECAY,
  // P4PARK-HOOK (#479): parking radius (see layers_p4_parking.ts P4PARK_DECAY).
  ...P4PARK_DECAY,
  // CARFRICTION-HOOK (#829): car-friction radius (see
  // layers_p4_carfriction.ts CARFRICTION_DECAY).
  ...CARFRICTION_DECAY,
  // MARUKOV-HOOK (#486): choropleth fallback widths (see layers_maru.ts).
  ...MARUKOV_DECAY,
  // FLOOD-HOOK (#487): floodzone radius (see layers_flood.ts FLOOD_DECAY —
  // INERT placeholder, polygons only: zero points, never evaluated).
  ...FLOOD_DECAY,
  // P4OSM-HOOK (#480): walkability + darkness radii (see layers_p4osm.ts P4OSM_DECAY).
  ...P4OSM_DECAY,
  // OOKLA-HOOK (#489): tileband join radii (see layers_p4_ookla.ts OOKLA_DECAY_KM).
  ...OOKLA_DECAY_KM,

  // MAAPARCEL-HOOK (#491): maaparcel radius (see layers_maaparcel.ts
  // MAAPARCEL_DECAY — INERT placeholder, polygons only: zero points,
  // never evaluated).
  ...MAAPARCEL_DECAY,

  // EELIS-HOOK (#488): nature-polygon radii (see layers_eelis.ts EELIS_DECAY —
  // INERT placeholders, polygons only: zero points, never evaluated).
  ...EELIS_DECAY,

  // PLANKTPR-HOOK (#492): polygon fallback width (see layers_planktpr.ts).
  ...PLANKTPR_DECAY,
  // TERVISE-HOOK (#494): bathing-water radius (see layers_tervise.ts TERVISE_DECAY).
  ...TERVISE_DECAY,

  // ASUMEDIA-HOOK (#495): per-asum fallback width (see
  // layers_asumedia.ts ASUMEDIA_DECAY — INERT, empty set).
  ...ASUMEDIA_DECAY,
  // PAASTE-HOOK (#493): paaste radius (see layers_paaste.ts PAASTE_DECAY).
  ...PAASTE_DECAY,
  // GBFS-HOOK (#688): gbfs radius (see layers_p4_gbfs.ts GBFS_DECAY).
  ...GBFS_DECAY,
  // SKIS-HOOK (#692): skis radius (see layers_p4_skis.ts SKIS_DECAY).
  ...SKIS_DECAY,
  // HARNO-HOOK (#687): harno radius (see layers_p4_harno.ts HARNO_DECAY).
  ...HARNO_DECAY,
  // VIIRS-HOOK (#719): viirs radius (see layers_p4_viirs.ts VIIRS_DECAY).
  ...VIIRS_DECAY,
  // SPORT-HOOK (#607): sport-venue radii (see layers_p4_sport.ts SPORT_DECAY).
  ...SPORT_DECAY,
  // EHIS-HOOK (#608): school radii (see layers_p4_ehis.ts EHIS_DECAY).
  ...EHIS_DECAY,
  // MEDRE-HOOK (#609): primary-care radii (see layers_p4_medre.ts MEDRE_DECAY).
  ...MEDRE_DECAY,
  // OHUSEIRE-HOOK (#610): station radius (see layers_p4_ohuseire.ts OHUSEIRE_DECAY).
  ...OHUSEIRE_DECAY,
  // KLIIMA-HOOK (#611): climate-cell radii (see layers_kliima.ts KLIIMA_DECAY).
  ...KLIIMA_DECAY,
  // POI-HOOK (#612): long-tail radii (see layers_p4_poi.ts POI_DECAY).
  ...POI_DECAY,
  // FIXIT-HOOK (#623): report-pin radius (see layers_p4_fixit.ts FIXIT_DECAY).
  ...FIXIT_DECAY,
  // SILLY-HOOK (#711): silly-bundle radii (see layers_p4_silly.ts SILLY_DECAY).
  ...SILLY_DECAY,
  // STATELAND-HOOK (#615): state/auction polygon radius (see
  // layers_p4_stateland.ts STATELAND_DECAY — INERT placeholder,
  // polygons only: zero points, never evaluated).
  ...STATELAND_DECAY,
  // DRAINAGE-HOOK (#616): network/outflow shape radius (see
  // layers_p4_maaparandus.ts MAAPARANDUS_DECAY — INERT placeholder, polygons
  // only: zero points, never evaluated).
  ...MAAPARANDUS_DECAY,
  // SOIL-HOOK (#617): soil contour radius (see layers_p4_soil.ts
  // SOIL_DECAY — INERT placeholder, polygons only: zero points, never
  // evaluated).
  ...SOIL_DECAY,
  // ETAK-HOOK (#618): etak contour radius (see layers_p4_etak.ts
  // ETAK_DECAY — INERT placeholder, polygons only: zero points, never
  // evaluated).
  ...ETAK_DECAY,
  // RELIEF-HOOK (#619): relief tint radius (see layers_p4_relief.ts
  // RELIEF_DECAY — INERT placeholder, tint only: zero points, never
  // evaluated).
  ...RELIEF_DECAY,
  // CANOPY-HOOK (#620): canopy tint radius (see layers_p4_canopy.ts
  // CANOPY_DECAY — INERT placeholder, tint only: zero points, never
  // evaluated).
  ...CANOPY_DECAY,
  // BUILDINGS-HOOK (#621): buildings tint radius (see
  // layers_p4_buildings.ts BUILDINGS_DECAY — INERT placeholder, tint
  // only: zero points, never evaluated).
  ...BUILDINGS_DECAY,
  // DENSITY-HOOK (#622): density square radius (see
  // layers_p4_density.ts DENSITY_DECAY — INERT placeholder, squares
  // only: zero points, never evaluated).
  ...DENSITY_DECAY,
  // FOREST-HOOK (#624): forest polygon radius (see
  // layers_p4_forest.ts FOREST_DECAY — INERT placeholder, polygons
  // only: zero points, never evaluated).
  ...FOREST_DECAY,
  // NOISE-HOOK (#625): noise band radius (see
  // layers_p4_noise.ts NOISE_DECAY — INERT placeholder, polygons
  // only: zero points, never evaluated).
  ...NOISE_DECAY,
  // HARBOUR-HOOK (#627): harbour radius (see
  // layers_p4_harbour.ts HARBOUR_DECAY — INERT placeholder, ports
  // score in dims_p4_harbour.py, never evaluated).
  ...HARBOUR_DECAY,
  // KPO-HOOK (#626): kpo zone radius (see
  // layers_p4_kpo.ts KPO_DECAY — INERT placeholder, polygons
  // only: zero points, never evaluated).
  ...KPO_DECAY,
  // DELAY-HOOK (#629): delay band radius (see
  // layers_p4_delay.ts DELAY_DECAY — INERT placeholder, polygons
  // only: zero points, never evaluated).
  ...DELAY_DECAY,
  // SEVESO-HOOK (#613): danger-polygon radius (see layers_p4_seveso.ts
  // SEVESO_DECAY — INERT placeholder, polygons only: zero points,
  // never evaluated).
  ...SEVESO_DECAY,
  // QUARRY-HOOK (#614): permit-polygon radius (see
  // layers_p4_quarry.ts QUARRY_DECAY — INERT placeholder, polygons
  // only: zero points, never evaluated).
  ...QUARRY_DECAY,
  // OUTAGE-HOOK (#729): outage radius (see layers_p4_outage.ts
  // OUTAGE_DECAY — city-grain window, 15 km).
  ...OUTAGE_DECAY,
  // GENV-HOOK (#124): environmental-exposure proxy radii (see layers_genv.ts GENV_DECAY_KM).
  ...GENV_DECAY_KM,
  // TRANSITCONN-HOOK: GTFS connectivity decay radius (see layers_transitconn.ts TRANSITCONN_DECAY_KM).
  ...TRANSITCONN_DECAY_KM,
};

/** Meaningful influence radius in km: drives scoring decay and the map field. */
export function radiusKmFor(layer: LayerId): number {
  return DECAY_KM[layer];
}

export const LAYERS: LayerDef[] = [
  {
    id: "parks",
    paramIds: [19],
    title: "Pargid ja rohealad",
    goodLabel: "roheline = lühike jalutuskäik rohealale",
    badLabel: "punane = pikk jalutuskäik rohealadeni",
    source: "kohalik väljavõte 2026-09-12 (kõndimisgraafik + haljasalad)",
    fallbackPoints: [
      { lat: 59.4386, lon: 24.7912 }, // Kadriorg
      { lat: 59.4318, lon: 24.7383 }, // Hirvepark
      { lat: 58.3785, lon: 26.7158 }, // Tartu Toomemägi
    ],
  },
  {
    id: "transit",
    paramIds: [15],
    title: "Ühistransport",
    goodLabel: "roheline = lühike jalutuskäik sagedase ühenduseni",
    badLabel: "punane = pikk jalutuskäik või harv ühendus",
    source: "kohalik väljavõte 2026-09-12 (kõndimisgraafik + GTFS väljumised)",
    fallbackPoints: [
      { lat: 59.4405, lon: 24.7369 }, // Balti jaam
      { lat: 59.4278, lon: 24.7611 }, // Viru
      { lat: 58.378, lon: 26.729 }, // Tartu kesklinn
    ],
  },
  {
    id: "schools",
    paramIds: [12, 123],
    title: "Koolid ja lasteaiad",
    goodLabel: "roheline = lühike jalutuskäik kooli/lasteaiani",
    badLabel: "punane = pikk jalutuskäik või koole pole",
    source: "kohalik väljavõte 2026-09-12 (kõndimisgraafik + amenity)",
    fallbackPoints: [
      { lat: 59.4326, lon: 24.7396 }, // Tallinna kesklinn
      { lat: 59.4211, lon: 24.7153 }, // Kristiine
      { lat: 58.3717, lon: 26.7219 }, // Tartu Karlova
    ],
  },
  {
    id: "walkability",
    paramIds: [14],
    title: "Jalutatavus",
    goodLabel: "roheline = tihe, hästi ühendatud tänavavõrk",
    badLabel: "punane = hõre võrk, pikad kõrvalteed",
    source: "kohalik väljavõte 2026-09-12 (kõndimisgraafiku ristmike tihedus)",
    fallbackPoints: [
      { lat: 59.4374, lon: 24.7454 }, // Vanalinn
      { lat: 59.4405, lon: 24.7369 }, // Balti jaam
    ],
  },
  {
    id: "pedinfra",
    paramIds: [84],
    title: "Kõnniteed",
    goodLabel: "roheline = tihe kõnniteedevõrk",
    badLabel: "punane = kõnniteed puuduvad",
    source: "kohalik väljavõte 2026-09-12 (kõndimisgraafik, kõnniteede km)",
    fallbackPoints: [
      { lat: 59.4374, lon: 24.7454 }, // Vanalinn
      { lat: 59.412, lon: 24.655 }, // Õismäe
    ],
  },
  {
    id: "cycling",
    paramIds: [102],
    title: "Rattateed",
    goodLabel: "roheline = tihe rattateedevõrk",
    badLabel: "punane = rattateed puuduvad",
    source: "kohalik väljavõte 2026-09-12 (kõndimisgraafik, rattateede km)",
    fallbackPoints: [
      { lat: 59.4437, lon: 24.7307 }, // Telliskivi
      { lat: 59.44, lon: 24.82 }, // Lasnamäe
    ],
  },
  {
    id: "grocery",
    paramIds: [103],
    title: "Toidupoed",
    goodLabel: "roheline = pood jalutuskäigu kaugusel",
    badLabel: "punane = poed kaugel",
    source: "kohalik väljavõte 2026-09-12 (kõndimisgraafik + shop)",
    fallbackPoints: [
      { lat: 59.4364, lon: 24.7536 }, // Viru
      { lat: 59.44, lon: 24.82 }, // Lasnamäe
    ],
  },
  {
    id: "healthcare",
    paramIds: [20],
    title: "Tervishoid",
    goodLabel: "roheline = apteek/arst jalutuskäigu kaugusel",
    badLabel: "punane = arstiabi kaugel",
    source: "kohalik väljavõte 2026-09-12 (kõndimisgraafik + amenity)",
    fallbackPoints: [
      { lat: 59.4364, lon: 24.7536 }, // Viru
      { lat: 59.412, lon: 24.655 }, // Õismäe
    ],
  },
  ...B1_LAYERS, // B1-HOOK(#98): Group 11 amenity layers (p86/87/89/108/313)
  // G07B-HOOK (#141): env-health B defs (p189/p202/p227) from ./layers_group07b.
  ...G07B_LAYERS,
  // G07D-HOOK (#143): env-health D defs (p409/p450) from ./layers_group07d.
  ...G07D_LAYERS,
  // G07C-HOOK(#142): env-health C def (p257) from ./layers_group07c.
  ...G07C_LAYERS,
  // G07-HOOK (#140): env-health defs (p61/p62) from ./layers_group07.
  ...G07_LAYERS,
  // B5-HOOK (#102): Group 14 defs (p13/p78/p315/p335/p467) from ./layers_batch5.
  ...BATCH5_DEFS,
  // G11D-HOOK (#135): leftover-B defs (p346/p470/p419/p466) from ./layers_group11d.
  ...G11D_LAYERS,
  // G06B-HOOK (#139): Group 6 leftover defs (p352/p353/p356) from ./layers_group06b.
  ...GROUP06B_DEFS,
  // G11C-HOOK (#134): Group 11 leftover-A defs (p88/p101/p124/p169/p190).
  ...G11C_DEFS,
  // B6-HOOK (#133): mobility/access defs (p220/p270/p386) from ./layers_batch6.
  ...BATCH6_DEFS,
  // G06-HOOK (#138): Group 6 def (p72) from ./layers_group06.
  ...GROUP06_DEFS,
  // G02B-HOOK (#137): lift-proxy def (p196) from ./layers_group02b.
  ...G02B_DEFS,
  // G03-HOOK (#151): drainage def (p50) from ./layers_group03.
  ...GROUP03_LAYERS,
  // G03D-HOOK (#154): moorage (p332) + shoredist (p340) defs from ./layers_group03d.
  ...GROUP03D_LAYERS,
  // G08A-HOOK (#167): wildfire def (p69) from ./layers_group08a.
  ...G08A_LAYERS,
  // G08D-HOOK (#170): vernalpool def (p447) from ./layers_group08d.
  ...G08D_LAYERS,
  // G08C-HOOK (#169): surgeroad (p334) + slidebuf (p336) defs from ./layers_group08c.
  ...GROUP08C_LAYERS,
  // G08B-HOOK (#168): windtunnel (p255) + saltspray (p333) defs from ./layers_group08b.
  ...GROUP08B_LAYERS,
  // G05B-HOOK (#162): gardens (p106) + buildout (p146) defs from ./layers_group05b.
  ...GROUP05B_LAYERS,
  // G05D-HOOK (#164): strsat (p230) def from ./layers_group05d.
  ...GROUP05D_LAYERS,
  // G05A-HOOK (#161): ehitus (p42) + korterstock (p44) defs from ./layers_group05a.
  ...GROUP05A_LAYERS,
  // G05C-HOOK (#163): commbleed (p223) + windsolar (p224) + viewshed (p225) defs from ./layers_group05c.
  ...GROUP05C_LAYERS,
  // G05E-HOOK (#165): equestrian (p381) def from ./layers_group05e.
  ...GROUP05E_LAYERS,
  // G05F-HOOK (#166): upcycle (p485) def from ./layers_group05f.
  ...GROUP05F_LAYERS,
  // G10R-HOOK (#171): skyview (p215) def from ./layers_group10rest.
  ...GROUP10REST_LAYERS,
  // G18A-HOOK (#172): dayopen (p34) + glassglare (p305) defs from ./layers_group18resta.
  ...GROUP18ARESTA_LAYERS,
  // G18B-HOOK (#173): fishbowl (p468) + mossrisk (p479) + daylight (p405) defs from ./layers_group18restb.
  ...GROUP18B_LAYERS,
  // G17A-HOOK (#177): compost (p187) + gritbin (p311) + leafdrop (p312) defs from ./layers_group17a.
  ...GROUP17A_LAYERS,
  // G17B-HOOK (#178): lawncare (p469) def from ./layers_group17b.
  ...GROUP17B_LAYERS,
  // G17R-HOOK (#196): privroad (p245) def from ./layers_group17rest.
  ...GROUP17REST_LAYERS,
  // B10C-HOOK (#230): utility defs (p53 water + p54 waste + p51 fiber/mobile) from ./layers_batch10c.
  ...BATCH10C_DEFS,
  // OSMDAILY-HOOK (#482): daily-life defs (P4-027/032/044/045/049/061 proxies) from ./layers_osmdaily.
  ...OSMDAILY_DEFS,
  // GTFS-HOOK (#483): gtfsstops def (p15, shared with transit — measured-only
  // point set vs default-filled set) from ./layers_gtfsstops.
  ...GTFSSTOPS_DEFS,
  // BUSMESH-HOOK (#769): transfer-node defs (p15 third leg — transfer
  // richness vs departure density) from ./layers_busmesh.
  ...BUSMESH_DEFS,
  // SHED-HOOK (#763): shed defs (P4-sõiduulatus polygons, operator
  // cache) from ./layers_p4_tomtom_sheds.
  ...SHED_LAYER_DEFS,
  // DATEX-HOOK (#763): DATEX defs (pole live tables, markers only)
  // from ./layers_datex.
  ...DATEX_DEFS,
  // INCIDENTS-HOOK (#763): incidents def (operator 6h cache, markers
  // only) from ./layers_p4_incidents.
  ...INCIDENTS_DEFS,
  // RSAFE-HOOK (#481): roadsafety def (p13, P4-012 proxy) from ./layers_roadsafety.
  ...RSAFE_DEFS,
  // P4-031-HOOK (#484): senscom DIY-air def (P4-031 slice, no
  // parameters3 id) from ./layers_p4_senscom.
  ...SENSCOM_LAYERS,
  // STATKOV-HOOK (#485): choropleth defs (P4-025/050/019 proxies) from ./layers_statkov.
  ...STATKOV_DEFS,
  // P4PARK-HOOK (#479): parking def (P4-013 bays+lots proxy) from ./layers_p4_parking.
  ...P4PARK_DEFS,
  // CARFRICTION-HOOK (#829): car-friction def (motor-vehicle
  // restrictions, sparse-kind) from ./layers_p4_carfriction.
  ...CARFRICTION_DEFS,
  // MARUKOV-HOOK (#486): choropleth defs (p41/p149/p43/p484) from ./layers_maru.
  ...MARUKOV_DEFS,
  // FLOOD-HOOK (#487): floodzone def (p112, KAUR zone choropleth) from ./layers_flood.
  ...FLOOD_DEFS,
  // P4OSM-HOOK (#480): walkability + darkness defs (P4-029 blockwalk + P4-035 darkness) from ./layers_p4osm.
  ...P4OSM_LAYERS,
  // OOKLA-HOOK (#489): quarterly-tile defs (P4-009 fixed/mobile bands,
  // no parameters3 id) from ./layers_p4_ookla.
  ...OOKLA_LAYERS,
  // ACCBLACK-HOOK (#490): accblack def (P4-012 measured slice) from ./layers_accblack.
  ...ACCBLACK_DEFS,

  // MAAPARCEL-HOOK (#491): maaparcel def (p364, kataster omandivorm-class
  // choropleth) from ./layers_maaparcel.
  ...MAAPARCEL_DEFS,

  // EELIS-HOOK (#488): nature-polygon defs (P4-015/024/030 slices, no
  // parameters3 ids) from ./layers_eelis.
  ...EELIS_DEFS,

  // PLANKTPR-HOOK (#492): designated-use polygon def (p47 exact fills)
  // from ./layers_planktpr.
  ...PLANKTPR_DEFS,
  // TERVISE-HOOK (#494): bathing-water def (P4-024 tervise) from ./layers_tervise.
  ...TERVISE_LAYERS,

  // ASUMEDIA-HOOK (#495): per-asum median def (dated negative,
  // empty-on-purpose) from ./layers_asumedia.
  ...ASUMEDIA_DEFS,
  // PAASTE-HOOK (#493): paaste def (P4-012 slice, no parameters3 id —
  // parameters3 p12 is schools) from ./layers_paaste.
  ...PAASTE_LAYERS,
  // GBFS-HOOK (#688): gbfs def (P4-GBFS station leg, no parameters3
  // id) from ./layers_p4_gbfs.
  ...GBFS_LAYERS,
  // SKIS-HOOK (#692): skis def (P4-skis leisure pins, no
  // parameters3 id) from ./layers_p4_skis.
  ...SKIS_LAYERS,
  // HARNO-HOOK (#687): harno def (P4-harno quality leg, no
  // parameters3 id) from ./layers_p4_harno.
  ...HARNO_LAYERS,
  // VIIRS-HOOK (#719): viirs def (P4-035 proxy leg, no parameters3
  // id) from ./layers_p4_viirs.
  ...VIIRS_LAYERS,
  // SPORT-HOOK (#607): sport-venue slice defs (P4-048 pool/hall/field,
  // no parameters3 id) from ./layers_p4_sport.
  ...SPORT_LAYERS,
  // EHIS-HOOK (#608): measured-school slice defs (P4-011
  // school/kindergarten/hobby, no parameters3 id) from
  // ./layers_p4_ehis. The OSM `schools` layer keeps its own tuning
  // (GTFS-vs-transit precedent — never re-tuned here).
  ...EHIS_LAYERS,
  // MEDRE-HOOK (#609): primary-care slice defs (P4-011 gp/clinic, no
  // parameters3 id, Step-1 honest-empty) from ./layers_p4_medre.
  ...MEDRE_LAYERS,
  // OHUSEIRE-HOOK (#610): official air-station def (P4-031 thin dots,
  // no parameters3 id — P4-031 shared with the DIY senscom leg by
  // scorer design) from ./layers_p4_ohuseire. dims_p4_senscom.py is
  // never re-tuned here.
  ...OHUSEIRE_LAYERS,
  // KLIIMA-HOOK (#611): climate-normals slice defs (frost/wet, no
  // parameters3 id) from ./layers_kliima.
  ...KLIIMA_LAYERS,
  // POI-HOOK (#612): long-tail slice defs (library/post/pharmacy, no
  // parameters3 id) from ./layers_p4_poi.
  ...POI_LAYERS,
  // FIXIT-HOOK (#623): report-pin def (markers only, no parameters3
  // id) from ./layers_p4_fixit.
  ...FIXIT_LAYERS,
  // SEVESO-HOOK (#613): danger-polygon def (Päästeamet ohualad,
  // polygons only, no parameters3 id) from ./layers_p4_seveso.
  ...SEVESO_DEFS,
  // STATELAND-HOOK (#615): state/auction polygon def (KATRI +
  // maaoksjon, polygons only, no parameters3 id) from
  // ./layers_p4_stateland.
  ...STATELAND_DEFS,
  // QUARRY-HOOK (#614): permit/watch polygon def (Maa-amet permits,
  // polygons only, no parameters3 id) from ./layers_p4_quarry.
  ...QUARRY_DEFS,
  // DRAINAGE-HOOK (#616): network/outflow shape def (maaparandus
  // GIS, polygons only, no parameters3 id) from ./layers_p4_maaparandus.
  ...MAAPARANDUS_DEFS,
  // SOIL-HOOK (#617): soil contour def (Maa-amet mullastiku kaart,
  // polygons only, no parameters3 id) from ./layers_p4_soil.
  ...SOIL_DEFS,
  // ETAK-HOOK (#618): etak contour def (ETAK maakate/hüdro, polygons
  // only, no parameters3 id) from ./layers_p4_etak.
  ...ETAK_DEFS,
  // RELIEF-HOOK (#619): relief tint def (DTM hypsometric tint,
  // taste-only, no parameters3 id) from ./layers_p4_relief.
  ...RELIEF_DEFS,
  // CANOPY-HOOK (#620): canopy tint def (CHM class tint,
  // taste-only, no parameters3 id) from ./layers_p4_canopy.
  ...CANOPY_DEFS,
  // BUILDINGS-HOOK (#621): buildings tint def (LoD1 height tint,
  // taste-only, no parameters3 id) from ./layers_p4_buildings.
  ...BUILDINGS_DEFS,
  // DENSITY-HOOK (#622): density square def (INSPIRE PD 1 km taste
  // choropleth, no parameters3 id) from ./layers_p4_density.
  ...DENSITY_DEFS,
  // FOREST-HOOK (#624): forest polygon def (metsamuutused bands,
  // polygons-only, no parameters3 id) from ./layers_p4_forest.
  ...FOREST_DEFS,
  // NOISE-HOOK (#625): noise band def (myrakaart Lden/Lnight bands,
  // polygons-only, no parameters3 id) from ./layers_p4_noise.
  ...NOISE_DEFS,
  // HARBOUR-HOOK (#627): harbour def (joined ports + AIS cells,
  // points + fills, no parameters3 id) from ./layers_p4_harbour.
  ...HARBOUR_DEFS,
  // KPO-HOOK (#626): kpo zone def (WFS restriction zones,
  // polygons-only, no parameters3 id) from ./layers_p4_kpo.
  ...KPO_DEFS,
  // DELAY-HOOK (#629): delay band def (harvested typical-delay
  // corridors, polygons-only, no parameters3 id) from
  // ./layers_p4_delay.
  ...DELAY_DEFS,
  // SILLY-HOOK (#711): silly-bundle slice defs (twelve markers-only
  // pins, no parameters3 id) from ./layers_p4_silly.
  ...SILLY_LAYERS,
  // OUTAGE-HOOK (#729): outage def (P4-009 power leg, no parameters3
  // id — parameters3 p9 is an inspection-group fact) from
  // ./layers_p4_outage.
  ...OUTAGE_LAYERS,
  // GENV-HOOK (#124): environmental-exposure proxy defs (p234/p408/p445/p63/p181)
  // from ./layers_genv.
  ...GENV_LAYERS,
  // TRANSITCONN-HOOK: GTFS connectivity + travel-speed def from ./layers_transitconn.
  ...TRANSITCONN_LAYERS,
];

/**
 * Dropdown/prev-next stepping over the LAYERS registry order (wraps
 * around at both ends; unknown ids restart at the first layer).
 * Pure — the /layers dropdown and its Eelmine/Järgmine buttons share
 * this so keyboard, select, and buttons can never disagree. Pinned
 * by test.
 */
export function stepLayerId(current: LayerId, delta: -1 | 1): LayerId {
  const idx = LAYERS.findIndex((l) => l.id === current);
  const next =
    idx === -1 ? 0 : (idx + delta + LAYERS.length) % LAYERS.length;
  return LAYERS[next].id;
}

// G02-HOOK (#136): Group 2 EHR batch-A params (p21/p30/p33/p35/p48) are
// deliberately NOT layers -- building attributes, not place fields
// (per-param verdicts in ./layers_group02). Locked by test: none of
// these ids may appear in any layer's paramIds.
/** parameters3.md ids with documented no-map verdicts (Group 2 EHR, #136). */
export const UNMAPPED_PARAMS: readonly number[] = GROUP02_UNMAPPED_PARAMS;

const TAGS: Record<LayerId, string> = {
  parks: 'n["leisure"~"park|garden|playground"];n["landuse"="recreation_ground"];',
  transit: 'n["public_transport"~"stop_position|platform"];n["railway"~"tram_stop|station"];n["highway"="bus_stop"];',
  schools: 'n["amenity"~"school|kindergarten|university|college"];',
  // Density layers (walkability/pedinfra/cycling) have no point features;
  // queries below document the source tags for future use.
  walkability: 'w["highway"~"residential|living_street|tertiary|secondary"];',
  pedinfra: 'w["highway"~"footway|path|pedestrian|steps"];',
  cycling: 'w["highway"="cycleway"];w["cycleway"~"lane|track"];',
  grocery: 'n["shop"~"supermarket|convenience|greengrocer|grocery|marketplace"];',
  healthcare: 'n["amenity"~"pharmacy|doctors|dentist"];',
  ...B1_TAGS, // B1-HOOK(#98)
  // G07B-HOOK (#141): env-health B queries (see layers_group07b.ts G07B_TAGS).
  ...G07B_TAGS,
  // G07D-HOOK (#143): env-health D queries (see layers_group07d.ts G07D_TAGS).
  ...G07D_TAGS,
  // G07C-HOOK(#142): env-health C query (see layers_group07c.ts G07C_TAGS).
  ...G07C_TAGS,
  // G07-HOOK (#140): env-health queries (see layers_group07.ts G07_TAGS).
  ...G07_TAGS,
  // B5-HOOK (#102): Group 14 queries (see layers_batch5.ts BATCH5_TAGS).
  ...BATCH5_TAGS,
  // G11D-HOOK (#135): leftover-B queries (see layers_group11d.ts G11D_TAGS).
  ...G11D_TAGS,
  // G06B-HOOK (#139): Group 6 leftover queries (see layers_group06b.ts GROUP06B_TAGS).
  ...GROUP06B_TAGS,
  // G11C-HOOK (#134): Group 11 leftover-A queries (layers_group11c.ts G11C_TAGS).
  ...G11C_TAGS,
  // B6-HOOK (#133): mobility/access queries (see layers_batch6.ts BATCH6_TAGS).
  ...BATCH6_TAGS,
  // G06-HOOK (#138): Group 6 query (see layers_group06.ts GROUP06_TAGS).
  ...GROUP06_TAGS,
  // G02B-HOOK (#137): lift-proxy query (see layers_group02b.ts G02B_TAGS).
  ...G02B_TAGS,
  // G03-HOOK (#151): drainage query (see layers_group03.ts GROUP03_TAGS).
  ...GROUP03_TAGS,
  // G03D-HOOK (#154): moorage + shoredist queries (see layers_group03d.ts GROUP03D_TAGS).
  ...GROUP03D_TAGS,
  // G08A-HOOK (#167): wildfire query (see layers_group08a.ts G08A_TAGS).
  ...G08A_TAGS,
  // G08D-HOOK (#170): vernalpool query (see layers_group08d.ts G08D_TAGS).
  ...G08D_TAGS,
  // G08C-HOOK (#169): surgeroad + slidebuf queries (see layers_group08c.ts GROUP08C_TAGS).
  ...GROUP08C_TAGS,
  // G08B-HOOK (#168): windtunnel + saltspray queries (see layers_group08b.ts GROUP08B_TAGS).
  ...GROUP08B_TAGS,
  // G05B-HOOK (#162): gardens + buildout queries (see layers_group05b.ts GROUP05B_TAGS).
  ...GROUP05B_TAGS,
  // G05D-HOOK (#164): strsat query (see layers_group05d.ts GROUP05D_TAGS).
  ...GROUP05D_TAGS,
  // G05A-HOOK (#161): ehitus + korterstock queries (see layers_group05a.ts GROUP05A_TAGS).
  ...GROUP05A_TAGS,
  // G05C-HOOK (#163): commbleed + windsolar + viewshed queries (see layers_group05c.ts GROUP05C_TAGS).
  ...GROUP05C_TAGS,
  // G05E-HOOK (#165): equestrian query (see layers_group05e.ts GROUP05E_TAGS).
  ...GROUP05E_TAGS,
  // G05F-HOOK (#166): upcycle query (see layers_group05f.ts GROUP05F_TAGS).
  ...GROUP05F_TAGS,
  // G10R-HOOK (#171): skyview query (see layers_group10rest.ts GROUP10REST_TAGS).
  ...GROUP10REST_TAGS,
  // G18A-HOOK (#172): dayopen + glassglare queries (see layers_group18resta.ts GROUP18ARESTA_TAGS).
  ...GROUP18ARESTA_TAGS,
  // G18B-HOOK (#173): fishbowl + mossrisk + daylight queries (see layers_group18restb.ts GROUP18B_TAGS).
  ...GROUP18B_TAGS,
  // G17A-HOOK (#177): compost + gritbin + leafdrop queries (see layers_group17a.ts GROUP17A_TAGS).
  ...GROUP17A_TAGS,
  // G17B-HOOK (#178): lawncare query (see layers_group17b.ts GROUP17B_TAGS).
  ...GROUP17B_TAGS,
  // G17R-HOOK (#196): privroad query (see layers_group17rest.ts GROUP17REST_TAGS).
  ...GROUP17REST_TAGS,
  // B10C-HOOK (#230): utility queries (see layers_batch10c.ts BATCH10C_TAGS).
  ...BATCH10C_TAGS,
  // OSMDAILY-HOOK (#482): daily-life queries (see layers_osmdaily.ts OSMDAILY_TAGS).
  ...OSMDAILY_TAGS,
  // GTFS-HOOK (#483): gtfsstops query (see layers_gtfsstops.ts GTFSSTOPS_TAGS).
  ...GTFSSTOPS_TAGS,
  // BUSMESH-HOOK (#769): transfer-node queries (see layers_busmesh.ts BUSMESH_TAGS).
  ...BUSMESH_TAGS,
  // SHED-HOOK (#763): shed queries (see layers_p4_tomtom_sheds.ts SHED_TAGS).
  ...SHED_TAGS,
  // DATEX-HOOK (#763): DATEX queries (see layers_datex.ts DATEX_TAGS).
  ...DATEX_TAGS,
  // INCIDENTS-HOOK (#763): incidents query (see layers_p4_incidents.ts INCIDENTS_TAGS).
  ...INCIDENTS_TAGS,
  // RSAFE-HOOK (#481): roadsafety query (see layers_roadsafety.ts RSAFE_TAGS).
  ...RSAFE_TAGS,
  // ACCBLACK-HOOK (#490): accblack source note (see layers_accblack.ts ACCBLACK_TAGS).
  ...ACCBLACK_TAGS,
  // P4-031-HOOK (#484): senscom source note (see layers_p4_senscom.ts SENSCOM_TAGS).
  ...SENSCOM_TAGS,
  // STATKOV-HOOK (#485): KOV polygon queries (see layers_statkov.ts STATKOV_TAGS).
  ...STATKOV_TAGS,
  // P4PARK-HOOK (#479): parking query (see layers_p4_parking.ts P4PARK_TAGS).
  ...P4PARK_TAGS,
  // CARFRICTION-HOOK (#829): car-friction query (see
  // layers_p4_carfriction.ts CARFRICTION_TAGS).
  ...CARFRICTION_TAGS,
  // MARUKOV-HOOK (#486): KOV polygon queries (see layers_maru.ts MARUKOV_TAGS).
  ...MARUKOV_TAGS,
  // FLOOD-HOOK (#487): floodzone source note (see layers_flood.ts FLOOD_TAGS —
  // WFS provenance, NOT runnable Overpass QL).
  ...FLOOD_TAGS,
  // P4OSM-HOOK (#480): walkability + darkness queries (see layers_p4osm.ts P4OSM_TAGS).
  ...P4OSM_TAGS,
  // OOKLA-HOOK (#489): tile source notes (see layers_p4_ookla.ts OOKLA_TAGS).
  ...OOKLA_TAGS,

  // MAAPARCEL-HOOK (#491): maaparcel source note (see
  // layers_maaparcel.ts MAAPARCEL_TAGS — WFS provenance, NOT runnable
  // Overpass QL).
  ...MAAPARCEL_TAGS,

  // EELIS-HOOK (#488): nature-polygon source notes (see layers_eelis.ts EELIS_TAGS —
  // WFS provenance, NOT runnable Overpass QL).
  ...EELIS_TAGS,

  // PLANKTPR-HOOK (#492): WFS source note (see layers_planktpr.ts PLANKTPR_TAGS).
  ...PLANKTPR_TAGS,
  // TERVISE-HOOK (#494): bathing-water source note (see layers_tervise.ts TERVISE_TAGS).
  ...TERVISE_TAGS,

  // ASUMEDIA-HOOK (#495): own-snapshot provenance note (see
  // layers_asumedia.ts ASUMEDIA_TAGS — NOT runnable Overpass QL).
  ...ASUMEDIA_TAGS,
  // PAASTE-HOOK (#493): paaste source note (see layers_paaste.ts
  // PAASTE_TAGS — prose, NOT an Overpass fragment).
  ...PAASTE_TAGS,
  // GBFS-HOOK (#688): gbfs source note (see layers_p4_gbfs.ts
  // GBFS_TAGS — prose, NOT an Overpass fragment).
  ...GBFS_TAGS,
  // SKIS-HOOK (#692): skis source note (see layers_p4_skis.ts
  // SKIS_TAGS — prose, NOT an Overpass fragment).
  ...SKIS_TAGS,
  // HARNO-HOOK (#687): harno source note (see layers_p4_harno.ts
  // HARNO_TAGS — prose, NOT an Overpass fragment).
  ...HARNO_TAGS,
  // VIIRS-HOOK (#719): viirs source note (see layers_p4_viirs.ts
  // VIIRS_TAGS — prose, NOT an Overpass fragment).
  ...VIIRS_TAGS,
  // SPORT-HOOK (#607): sport-venue source notes (see layers_p4_sport.ts
  // SPORT_TAGS — prose, NOT an Overpass fragment).
  ...SPORT_TAGS,
  // EHIS-HOOK (#608): school source notes (see layers_p4_ehis.ts
  // EHIS_TAGS — prose, NOT an Overpass fragment).
  ...EHIS_TAGS,
  // MEDRE-HOOK (#609): primary-care source notes (see
  // layers_p4_medre.ts MEDRE_TAGS — prose, NOT an Overpass fragment).
  ...MEDRE_TAGS,
  // OHUSEIRE-HOOK (#610): station source note (see
  // layers_p4_ohuseire.ts OHUSEIRE_TAGS — prose, NOT an Overpass
  // fragment).
  ...OHUSEIRE_TAGS,
  // KLIIMA-HOOK (#611): climate-normals source notes (see
  // layers_kliima.ts KLIIMA_TAGS — prose, NOT an Overpass fragment).
  ...KLIIMA_TAGS,
  // POI-HOOK (#612): long-tail source notes (see layers_p4_poi.ts
  // POI_TAGS — prose, NOT an Overpass fragment).
  ...POI_TAGS,
  // FIXIT-HOOK (#623): report-pin source note (see
  // layers_p4_fixit.ts FIXIT_TAGS — prose, NOT an Overpass fragment).
  ...FIXIT_TAGS,
  // SILLY-HOOK (#711): silly-bundle source notes (see
  // layers_p4_silly.ts SILLY_TAGS — runnable Overpass fragments; the
  // app serves the frozen snapshot, never live Overpass).
  ...SILLY_TAGS,
  // STATELAND-HOOK (#615): state/auction source note (see
  // layers_p4_stateland.ts STATELAND_TAGS — prose, NOT an Overpass
  // fragment).
  ...STATELAND_TAGS,
  // DRAINAGE-HOOK (#616): network/outflow source note (see
  // layers_p4_maaparandus.ts MAAPARANDUS_TAGS — prose, NOT an Overpass
  // fragment).
  ...MAAPARANDUS_TAGS,
  // SOIL-HOOK (#617): soil contour source note (see
  // layers_p4_soil.ts SOIL_TAGS — prose, NOT an Overpass fragment).
  ...SOIL_TAGS,
  // ETAK-HOOK (#618): etak contour source note (see
  // layers_p4_etak.ts ETAK_TAGS — prose, NOT an Overpass fragment).
  ...ETAK_TAGS,
  // RELIEF-HOOK (#619): relief tint source note (see
  // layers_p4_relief.ts RELIEF_TAGS — prose, NOT an Overpass fragment).
  ...RELIEF_TAGS,
  // CANOPY-HOOK (#620): canopy tint source note (see
  // layers_p4_canopy.ts CANOPY_TAGS — prose, NOT an Overpass fragment).
  ...CANOPY_TAGS,
  // BUILDINGS-HOOK (#621): buildings tint source note (see
  // layers_p4_buildings.ts BUILDINGS_TAGS — prose, NOT an Overpass fragment).
  ...BUILDINGS_TAGS,
  // DENSITY-HOOK (#622): density square source note (see
  // layers_p4_density.ts DENSITY_TAGS — prose, NOT an Overpass fragment).
  ...DENSITY_TAGS,
  // FOREST-HOOK (#624): forest polygon source note (see
  // layers_p4_forest.ts FOREST_TAGS — prose, NOT an Overpass fragment).
  ...FOREST_TAGS,
  // NOISE-HOOK (#625): noise band source note (see
  // layers_p4_noise.ts NOISE_TAGS — prose, NOT an Overpass fragment).
  ...NOISE_TAGS,
  // HARBOUR-HOOK (#627): harbour source note (see
  // layers_p4_harbour.ts HARBOUR_TAGS — prose, NOT an Overpass fragment).
  ...HARBOUR_TAGS,
  // KPO-HOOK (#626): kpo zone source note (see
  // layers_p4_kpo.ts KPO_TAGS — prose, NOT an Overpass fragment).
  ...KPO_TAGS,
  // DELAY-HOOK (#629): delay band source note (see
  // layers_p4_delay.ts DELAY_TAGS — prose, NOT an Overpass fragment).
  ...DELAY_TAGS,
  // SEVESO-HOOK (#613): danger-polygon source note (see
  // layers_p4_seveso.ts SEVESO_TAGS — prose, NOT an Overpass fragment).
  ...SEVESO_TAGS,
  // QUARRY-HOOK (#614): permit-polygon source note (see
  // layers_p4_quarry.ts QUARRY_TAGS — prose, NOT an Overpass fragment).
  ...QUARRY_TAGS,
  // OUTAGE-HOOK (#729): outage source note (see
  // layers_p4_outage.ts OUTAGE_TAGS — prose, NOT an Overpass fragment).
  ...OUTAGE_TAGS,
  // GENV-HOOK (#124): environmental-exposure source queries (see layers_genv.ts GENV_TAGS).
  ...GENV_TAGS,
  // TRANSITCONN-HOOK: GTFS connectivity source query (see layers_transitconn.ts TRANSITCONN_TAGS).
  ...TRANSITCONN_TAGS,
};

/** Overpass QL for the layer inside the bbox (south,west,north,east). */
export function overpassQueryFor(layer: LayerId, bbox: BBoxLike): string {
  const bb = `${bbox.minlat},${bbox.minlon},${bbox.maxlat},${bbox.maxlon}`;
  const body = TAGS[layer].replaceAll("n[", `nwr[`);
  return `[out:json][timeout:25];(${body.replaceAll("];", `](${bb});`)});out center 2000;`;
}

interface OverpassElement {
  type?: unknown;
  lat?: unknown;
  lon?: unknown;
  center?: { lat?: unknown; lon?: unknown };
  tags?: unknown;
}

/** Nodes and way/relation centers become points; coordless junk is skipped. */
export function parseOverpassElements(payload: unknown): LayerPoint[] {
  const elements = (payload as { elements?: unknown })?.elements;
  if (!Array.isArray(elements)) return [];
  const out: LayerPoint[] = [];
  for (const e of elements as OverpassElement[]) {
    const lat = e?.lat ?? e?.center?.lat;
    const lon = e?.lon ?? e?.center?.lon;
    if (typeof lat !== "number" || typeof lon !== "number") continue;
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue;
    const tags = pickFeatureTags(e?.tags);
    out.push(tags ? { lat, lon, tags } : { lat, lon });
  }
  return out;
}

/** Transit mode from stop tags; null when unrecognized (counts as a stop, not a mode). */
export function stopMode(tags: Record<string, string> | undefined): string | null {
  if (!tags) return null;
  if (tags.railway === "tram_stop") return "tram";
  if (tags.railway === "station" || tags.railway === "stop") return "train";
  if (tags.public_transport === "station") return "train";
  if (
    tags.highway === "bus_stop" ||
    tags.public_transport === "platform" ||
    tags.public_transport === "stop_position"
  ) {
    return "bus";
  }
  return null;
}

/**
 * Score spec per layer. The "area" kind is total nearby area, saturating:
 * score = 100·S/(S+half), linear in area (two 10-ha parks equal one
 * 20-ha park) with distance falloff from the kernel. "trips" is the same
 * shape over nearby weekday departures (two 500-trip stops equal one
 * 1000-trip stop) plus a multi-mode kicker; "variety" is a base+bonus
 * agglomeration for schools.
 */
export interface AreaSpec {
  kind: "area";
  /** Hectares scoring 50 next to the feature (saturation midpoint). */
  half: number;
}

export interface TripsSpec {
  kind: "trips";
  /** Departures scoring 50 next to the stop (saturation midpoint). */
  half: number;
  /** Flat bonus when distinct modes mix nearby. */
  modeBonus: number;
  /** Distinct modes nearby that earn the bonus. */
  minModes: number;
}

/**
 * Inverse proximity ("avoid") spec: score FALLS with nearness.
 * score = 100·(1−2^(−d/half)), d = walk/Euclidean km to the nearest
 * feature: 0 on top of a feature, 50 at `half` km, →100 far away.
 * G06B woodfire (p356 fire-spread attention) uses it: green = far from
 * mapped wooden houses. G05D strsat (p230 STR saturation) uses it too:
 * green = far from mapped tourist beds. Null (no feature in range)
 * stays null — the raster/window path renders it red as
 * honestly-unknown, same as every other layer.
 */
export interface AvoidSpec {
  kind: "avoid";
  /** Walk-km from the nearest feature scoring 50 (woodfire: 0.21). */
  half: number;
}

/**
 * Inverse count-kernel ("sparse") spec: score FALLS with density.
 * score = 100·half/(S+half), S = Gaussian count (sigma = radiusKmFor):
 * half-count scores 50, empty reads 100 (measured open, honestly known
 * — NOT unknown like area-kind deserts). G18B daylight (p405 open-sky
 * proxy, #173) is the first use: green = sparse buildings = open sky.
 */
export interface SparseSpec {
  kind: "sparse";
  /** Gaussian count scoring 50 (daylight: 150). */
  half: number;
}

export type BonusSpec =
  | AreaSpec
  | TripsSpec
  | { kind: "variety"; key: string; values: string[]; per: number; cap: number }
  // B6-HOOK (#133) + G07-HOOK (#140) + G03-HOOK (#151): nearest-source
  // calmness/cleanliness/drainage goodness (0 on the source, 50 at halfM).
  // G07B-HOOK (#141): nearest-source cleanliness (0 on the source, 50 at
  // halfM). Same kind the G07-A batch (#140) adds — identical semantics,
  // shared on purpose; if #140 lands first this union member dedupes on
  // rebase.
  // G11D-HOOK (#135): nearest-source calmness for inverted badness
  // layers (trailprivacy): 0 on the source, 50 at halfM (GENV designed
  // this kind but never wired it; G11D is the first wired use).
  // G07D-HOOK (#143): nearest-source cleanliness (0 on the source, 50 at
  // halfM). Same kind the G07-A/B batches (#140/#141) add — identical
  // semantics, shared on purpose; dedupes on rebase.
  | AvoidSpec
  // G18B-HOOK (#173): inverse count-kernel spec (green where sparse —
  // daylight p405 open-sky proxy, first use).
  | SparseSpec
  // B10C-HOOK (#230): measured-coverage discs (mobile p51) — self-scaling
  // 0..100 off the measured ranges (the ranges ARE the calibration, no
  // half); sigma is the Euclidean fallback kernel width when the raster
  // is missing.
  | { kind: "cover"; sigma: number }
  // B6-HOOK (#133) + G07-HOOK (#140): nearest-source calmness/cleanliness
  // (0 on the source, 50 at halfM).
  | { kind: "quiet"; halfM: number }
  // P4-031-HOOK (#484): hard-radius witness-count bands (senscom DIY
  // air): cells count distinct sensor points within radiusM (hard
  // cutoff, no smoothing) and map to one/twoThree/fourPlus — byte
  // parity with the dims_p4_senscom scorer bands. Zero witnesses stays
  // unknown (renders red, never zero).
  | BandsSpec
  // OOKLA-HOOK (#489): nearest-tile download bands (ookla fixed /
  // mobile): cells join the nearest QUALIFYING tile centroid within
  // radiusM (hard cutoff, no smoothing — byte parity with the
  // dims_p4_ookla scorer) and map its download average to
  // weak/mid/strong/top. No qualifying tile stays unknown (renders
  // red, never zero).
  | TilebandSpec
  // TERVISE-HOOK (#494): nearest-point quality bands (Terviseamet
  // bathing water): each cell takes the NEAREST point's q within
  // radiusM (hard cutoff, no smoothing) — byte parity with
  // batch_tervise.py quality_band. No point in radius, or nearest q
  // absent, stays unknown (renders red, never zero).
  | QbandsSpec
  // SPORT-HOOK (#607): nearest-venue distance bands (sport pool/hall/
  // field): each cell takes the NEAREST sliced venue's distance band
  // within radiusM (hard cutoff, no smoothing) — byte parity with
  // PROX_BANDS in services/scoring/dims_p4_sportreg.py. No venue in
  // radius stays unknown (renders red, never zero).
  | DbandsSpec
  // FIXIT-HOOK (#623): report pins (annateada complaints) — markers
  // ONLY, never a score. The field stays unknown everywhere BY
  // DECISION (pins measure reporting activity, not place quality), so
  // there is no scorer table to mirror and no radius/bands to tune.
  | PinsSpec
  // 807-HOOK (#807): polygon-membership zones — values ride leaf band tables (see zones807.ts).
  | ZonesSpec;

/**
 * Hard-radius witness-count band spec (P4-031-HOOK #484 — senscom DIY
 * air, first use). Values live in ./layers_p4_senscom (SENSCOM_BANDS).
 */
export interface BandsSpec {
  kind: "bands";
  /** Hard join radius in metres (senscom: 500). */
  radiusM: number;
  /** Band for exactly 1 witness in radius (senscom: 60). */
  one: number;
  /** Band for 2-3 witnesses (senscom: 70). */
  twoThree: number;
  /** Band for 4+ witnesses (senscom: 80, cap). */
  fourPlus: number;
}

/**
 * Nearest-tile download-band spec (OOKLA-HOOK #489 — ookla fixed /
 * mobile, first use). Values live in ./layers_p4_ookla (OOKLA_BANDS,
 * OOKLA_RADIUS_M, OOKLA_MIN_TESTS).
 */
export interface TilebandSpec {
  kind: "tileband";
  /** Hard join radius in metres (ookla: 1000). */
  radiusM: number;
  /** Minimum quarterly tests for a tile to qualify (ookla: 5). */
  minTests: number;
  /** Band below 30 Mbit/s (ookla: 35). */
  weak: number;
  /** Band below 100 Mbit/s (ookla: 55). */
  mid: number;
  /** Band below 300 Mbit/s (ookla: 75). */
  strong: number;
  /** Band at/above 300 Mbit/s, the cap (ookla: 85). */
  top: number;
}

/**
 * Nearest-point quality-band spec (TERVISE-HOOK #494 — Terviseamet
 * bathing water, first use). Values live in ./layers_tervise
 * (TERVISE_RADIUS_M; bands ride per-point q from batch_tervise.py).
 */
export interface QbandsSpec {
  kind: "qbands";
  /** Hard join radius in metres (tervise: 1000). */
  radiusM: number;
}

/**
 * Nearest-venue distance-band spec (SPORT-HOOK #607 — sport pool/hall/
 * field, first use). Values live in ./layers_p4_sport (SPORT_RADIUS_M
 * + SPORT_EDGES_M — byte parity with PROX_BANDS in
 * services/scoring/dims_p4_sportreg.py).
 */
export interface DbandsSpec {
  kind: "dbands";
  /** Hard join radius in metres (sport: 2000, the outer band edge). */
  radiusM: number;
  /** [edgeM, band] pairs, nearest first (sport: 500->80/1000->65/2000->50). */
  edges: [number, number][];
}

/**
 * Report-pin marker spec (FIXIT-HOOK #623 — annateada complaints,
 * first use). No fields: the layer renders markers only. Values live
 * in ./layers_p4_fixit (FIXIT_VINTAGE for the status label).
 */
export interface PinsSpec {
  kind: "pins";
}

// 807-HOOK (#807): polygon-membership zone spec — the scored shapes live in zones807.ts, not here.
export interface ZonesSpec {
  kind: "zones";
}

export function bonusSpecFor(layer: LayerId): BonusSpec {
  // TERVISE-HOOK (#494): tervise quality-band spec lives in layers_tervise.ts.
  if (isTerviseLayerId(layer)) return terviseBonusSpecFor(layer);
  // SPORT-HOOK (#607): sport distance-band specs live in layers_p4_sport.ts.
  if (isSportLayerId(layer)) return sportBonusSpecFor(layer);
  // EHIS-HOOK (#608): school distance-band specs live in
  // layers_p4_ehis.ts (same dbands kernel, same band table).
  if (isEhisLayerId(layer)) return ehisBonusSpecFor(layer);
  // MEDRE-HOOK (#609): primary-care distance-band specs live in
  // layers_p4_medre.ts (same dbands kernel; dormant until Step 2).
  if (isMedreLayerId(layer)) return medreBonusSpecFor(layer);
  // OHUSEIRE-HOOK (#610): flat district-band spec lives in
  // layers_p4_ohuseire.ts (same dbands kernel, 1-station leg).
  if (isOhuseireLayerId(layer)) return ohuseireBonusSpecFor(layer);
  // KLIIMA-HOOK (#611): climate-normals quality-band specs live in
  // layers_kliima.ts (same qbands kernel as tervise; bands ride the
  // harvested normals, not distance).
  if (isKliimaLayerId(layer)) return kliimaBonusSpecFor(layer);
  // POI-HOOK (#612): long-tail distance-band specs live in
  // layers_p4_poi.ts (same dbands kernel; bands ride the register
  // harvest, not OSM).
  if (isPoiLayerId(layer)) return poiBonusSpecFor(layer);
  // FIXIT-HOOK (#623): report-pin marker spec lives in
  // layers_p4_fixit.ts (markers only — no scorer table to mirror).
  if (isFixitLayerId(layer)) return fixitBonusSpecFor(layer);
  // SILLY-HOOK (#711): silly-bundle marker specs live in
  // layers_p4_silly.ts (markers only — no scorer table to mirror).
  if (isSillyLayerId(layer)) return sillyBonusSpecFor(layer);
  // STATELAND-HOOK (#615): state/auction polygon spec lives in
  // ./layers_p4_stateland (INERT — polygons only, never evaluated).
  const stateland = bonusSpecForStateland(layer);
  if (stateland) return stateland;
  // DRAINAGE-HOOK (#616): network/outflow shape spec lives in
  // ./layers_p4_maaparandus (INERT — polygons only, never evaluated).
  const drainage = bonusSpecForMaaparandus(layer);
  if (drainage) return drainage;
  // SOIL-HOOK (#617): soil contour spec lives in ./layers_p4_soil
  // (INERT — polygons only, never evaluated).
  const soil = bonusSpecForSoil(layer);
  if (soil) return soil;
  // ETAK-HOOK (#618): etak contour spec lives in ./layers_p4_etak
  // (INERT — polygons only, never evaluated).
  const etak = bonusSpecForEtak(layer);
  if (etak) return etak;
  // RELIEF-HOOK (#619): relief tint spec lives in ./layers_p4_relief
  // (INERT — tint only, never evaluated).
  const relief = bonusSpecForRelief(layer);
  if (relief) return relief;
  // CANOPY-HOOK (#620): canopy tint spec lives in ./layers_p4_canopy
  // (INERT — tint only, never evaluated).
  const canopy = bonusSpecForCanopy(layer);
  if (canopy) return canopy;
  // BUILDINGS-HOOK (#621): buildings tint spec lives in
  // ./layers_p4_buildings (INERT — tint only, never evaluated).
  const buildings = bonusSpecForBuildings(layer);
  if (buildings) return buildings;
  // DENSITY-HOOK (#622): density square spec lives in
  // ./layers_p4_density (INERT — squares only, never evaluated).
  const density = bonusSpecForDensity(layer);
  if (density) return density;
  // FOREST-HOOK (#624): forest polygon spec lives in
  // ./layers_p4_forest (INERT — polygons only, never evaluated; the
  // live scorer leg is dims_p4_forestchange.py).
  const forest = bonusSpecForForest(layer);
  if (forest) return forest;
  // NOISE-HOOK (#625): noise band spec lives in
  // ./layers_p4_noise (INERT — polygons only, never evaluated; the
  // live scorer leg is dims_p4_noisemap.py).
  const noise = bonusSpecForNoise(layer);
  if (noise) return noise;
  // HARBOUR-HOOK (#627): harbour spec lives in
  // ./layers_p4_harbour (INERT — ports + fills, never evaluated; the
  // live scorer legs are dims_p4_harbour.py).
  const harbour = bonusSpecForHarbour(layer);
  if (harbour) return harbour;
  // KPO-HOOK (#626): kpo zone spec lives in
  // ./layers_p4_kpo (INERT — polygons only, never evaluated; the
  // live scorer legs are dims_p4_kitsendus.py).
  const kpo = bonusSpecForKpo(layer);
  if (kpo) return kpo;
  // DELAY-HOOK (#629): delay band spec lives in
  // ./layers_p4_delay (INERT — polygons only, never evaluated; the
  // live scorer legs are dims_p4_typical_delay.py).
  const delay = bonusSpecForDelay(layer);
  if (delay) return delay;
  // SEVESO-HOOK (#613): danger-polygon spec lives in
  // ./layers_p4_seveso (INERT — polygons only, never evaluated).
  const seveso = bonusSpecForSeveso(layer);
  if (seveso) return seveso;
  // QUARRY-HOOK (#614): permit-polygon spec lives in
  // ./layers_p4_quarry (INERT — polygons only, never evaluated).
  const quarry = bonusSpecForQuarry(layer);
  if (quarry) return quarry;
  // P4-031-HOOK (#484): senscom band spec lives in layers_p4_senscom.ts.
  if (isSenscomLayerId(layer)) return senscomBonusSpecFor(layer);
  // ACCBLACK-HOOK (#490): accblack avoid spec lives in layers_accblack.ts.
  const accblack = bonusSpecForAccBlack(layer);
  if (accblack) return accblack;
  // B1-HOOK(#98): batch B1 specs live in layers_batch1.ts.
  if (isB1LayerId(layer)) return b1BonusSpecFor(layer);
  // G07B-HOOK(#141): env-health B specs live in layers_group07b.ts.
  if (isG07BLayerId(layer)) return g07bBonusSpecFor(layer);
  // G08D-HOOK(#170): flood/climate-D specs live in layers_group08d.ts.
  if (isG08DLayerId(layer)) return g08dBonusSpecFor(layer);
  // G07D-HOOK(#143): env-health D specs live in layers_group07d.ts.
  if (isG07DLayerId(layer)) return g07dBonusSpecFor(layer);
  // G07C-HOOK(#142): env-health C specs live in layers_group07c.ts.
  if (isG07CLayerId(layer)) return g07cBonusSpec(layer);
  // G07-HOOK(#140): env-health specs live in layers_group07.ts.
  if (isG07LayerId(layer)) return g07BonusSpecFor(layer);
  switch (layer) {
    case "parks":
      // Area-proportional: total nearby hectares, saturating (half = 15).
      // Calibrated on the walk-graph raster (Tallinn median mid-ramp;
      // the old half = 3 saturated the whole city once true polygon
      // hectares were summed). Drives the Euclidean fallback; the walk
      // raster has it baked in and is contract-checked (loadLayerRaster).
      return { kind: "area", half: 15 };
    case "transit":
      // Trips-proportional: total nearby weekday departures, saturating
      // (half = 1500). Calibrated on the walk-graph raster: Tallinn median
      // mid-ramp with Balti jaam at 100 and Raekoja plats at ~40. This spec
      // drives the Euclidean fallback; the walk raster has it baked in and
      // is contract-checked against these numbers (see loadTransitDistance).
      return { kind: "trips", half: 1500, modeBonus: 10, minModes: 2 };
    case "walkability":
      // Junction density from the foot graph (p14, half = 300 junctions).
      // Histogram-locked: Tallinn median mid-ramp (city grids are dense).
      return { kind: "area", half: 300 };
    case "pedinfra":
      // Dedicated footway km nearby (p84, half = 12 km).
      return { kind: "area", half: 12 };
    case "cycling":
      // Cycleway km nearby (p102, half = 3 km).
      return { kind: "area", half: 3 };
    case "grocery":
      // Nearby everyday food stores, unweighted counts (p103, half = 6).
      return { kind: "area", half: 6 };
    case "healthcare":
      // Nearby pharmacies/doctors/dentists, unweighted (p20, half = 20).
      return { kind: "area", half: 20 };
    case "schools":
      return {
        kind: "variety",
        key: "amenity",
        values: ["school", "kindergarten", "university", "college"],
        per: 12,
        cap: 36,
      };
  }
  // B5-HOOK (#102): Group 14 specs live in ./layers_batch5.
  const b5 = bonusSpecForBatch5(layer);
  if (b5) return b5;
  // G11D-HOOK (#135): leftover-B specs live in ./layers_group11d.
  if (isG11DLayerId(layer)) return g11dBonusSpecFor(layer);
  // G06B-HOOK (#139): Group 6 leftover specs live in ./layers_group06b.
  const g06b = bonusSpecForGroup06B(layer);
  if (g06b) return g06b;
  // G11C-HOOK (#134): Group 11 leftover-A specs live in ./layers_group11c.
  const g11c = bonusSpecForGroup11C(layer);
  if (g11c) return g11c;
  // B6-HOOK (#133): mobility/access specs live in ./layers_batch6.
  const b6 = bonusSpecForBatch6(layer);
  if (b6) return b6;
  // G06-HOOK (#138): Group 6 spec lives in ./layers_group06.
  const g06 = bonusSpecForGroup06(layer);
  if (g06) return g06;
  // G02B-HOOK (#137): lift-proxy spec lives in ./layers_group02b.
  const g02b = bonusSpecForGroup02b(layer);
  if (g02b) return g02b;
  // G03-HOOK (#151): drainage spec lives in ./layers_group03.
  const g03 = bonusSpecForGroup03(layer);
  if (g03) return g03;
  // G03D-HOOK (#154): moorage + shoredist specs live in ./layers_group03d.
  const g03d = bonusSpecForGroup03D(layer);
  if (g03d) return g03d;
  // G08A-HOOK (#167): wildfire spec lives in ./layers_group08a.
  const g08a = bonusSpecForGroup08A(layer);
  if (g08a) return g08a;
  // G08C-HOOK (#169): surgeroad + slidebuf specs live in ./layers_group08c.
  const g08c = bonusSpecForGroup08C(layer);
  if (g08c) return g08c;
  // G08B-HOOK (#168): windtunnel + saltspray specs live in ./layers_group08b.
  const g08b = bonusSpecForGroup08B(layer);
  if (g08b) return g08b;
  // G05B-HOOK (#162): gardens + buildout specs live in ./layers_group05b.
  const g05b = bonusSpecForGroup05B(layer);
  if (g05b) return g05b;
  // G05D-HOOK (#164): strsat spec lives in ./layers_group05d.
  const g05d = bonusSpecForGroup05D(layer);
  if (g05d) return g05d;
  // G05A-HOOK (#161): ehitus + korterstock specs live in ./layers_group05a.
  const g05a = bonusSpecForGroup05A(layer);
  if (g05a) return g05a;
  // G05C-HOOK (#163): commbleed + windsolar + viewshed specs live in ./layers_group05c.
  const g05c = bonusSpecForGroup05C(layer);
  if (g05c) return g05c;
  // G05E-HOOK (#165): equestrian spec lives in ./layers_group05e.
  const g05e = bonusSpecForGroup05E(layer);
  if (g05e) return g05e;
  // G05F-HOOK (#166): upcycle spec lives in ./layers_group05f.
  const g05f = bonusSpecForGroup05F(layer);
  if (g05f) return g05f;
  // G10R-HOOK (#171): skyview spec lives in ./layers_group10rest.
  const g10r = bonusSpecForGroup10Rest(layer);
  if (g10r) return g10r;
  // G18A-HOOK (#172): dayopen + glassglare specs live in ./layers_group18resta.
  const g18a = bonusSpecForGroup18ARestA(layer);
  if (g18a) return g18a;
  // G18B-HOOK (#173): fishbowl + mossrisk + daylight specs live in ./layers_group18restb.
  const g18b = bonusSpecForGroup18B(layer);
  if (g18b) return g18b;
  // G17A-HOOK (#177): compost + gritbin + leafdrop specs live in ./layers_group17a.
  const g17a = bonusSpecForGroup17A(layer);
  if (g17a) return g17a;
  // G17B-HOOK (#178): lawncare spec lives in ./layers_group17b.
  const g17b = bonusSpecForGroup17B(layer);
  if (g17b) return g17b;
  // G17R-HOOK (#196): privroad spec lives in ./layers_group17rest.
  const g17r = bonusSpecForGroup17Rest(layer);
  if (g17r) return g17r;
  // B10C-HOOK (#230): utility specs live in ./layers_batch10c.
  const b10c = bonusSpecForBatch10C(layer);
  if (b10c) return b10c;
  // OSMDAILY-HOOK (#482): daily-life specs live in ./layers_osmdaily.
  const osmdaily = bonusSpecForOsmdaily(layer);
  if (osmdaily) return osmdaily;
  // GTFS-HOOK (#483): gtfsstops spec lives in ./layers_gtfsstops.
  const gtfs = bonusSpecForGtfsstops(layer);
  if (gtfs) return gtfs;
  // BUSMESH-HOOK (#769): transfer-node specs live in ./layers_busmesh.
  const busmesh = bonusSpecForBusmesh(layer);
  if (busmesh) return busmesh;
  // SHED-HOOK (#763): shed specs live in ./layers_p4_tomtom_sheds.
  const sheds = bonusSpecForSheds(layer);
  if (sheds) return sheds;
  // DATEX-HOOK (#763): DATEX specs live in ./layers_datex.
  const datex = bonusSpecForDatex(layer);
  if (datex) return datex;
  // INCIDENTS-HOOK (#763): incidents spec lives in ./layers_p4_incidents.
  const incidents = bonusSpecForIncidents(layer);
  if (incidents) return incidents;
  // RSAFE-HOOK (#481): roadsafety spec lives in ./layers_roadsafety.
  const rsafe = bonusSpecForRsafe(layer);
  if (rsafe) return rsafe;
  // STATKOV-HOOK (#485): choropleth specs live in ./layers_statkov.
  const statkov = bonusSpecForStatKov(layer);
  if (statkov) return statkov;
  // P4PARK-HOOK (#479): parking spec lives in ./layers_p4_parking.
  const p4park = bonusSpecForP4Parking(layer);
  if (p4park) return p4park;
  // CARFRICTION-HOOK (#829): car-friction sparse spec lives in
  // ./layers_p4_carfriction.
  const carfriction = bonusSpecForCarfriction(layer);
  if (carfriction) return carfriction;
  // MARUKOV-HOOK (#486): choropleth specs live in ./layers_maru.
  const marukov = bonusSpecForMaruKov(layer);
  if (marukov) return marukov;
  // FLOOD-HOOK (#487): floodzone spec lives in ./layers_flood (INERT —
  // polygons only, never evaluated).
  const flood = bonusSpecForFlood(layer);
  if (flood) return flood;
  // P4OSM-HOOK (#480): walkability + darkness specs live in ./layers_p4osm.
  const p4osm = bonusSpecForP4OSM(layer);
  if (p4osm) return p4osm;
  // OOKLA-HOOK (#489): tileband specs live in ./layers_p4_ookla.
  if (isOoklaLayerId(layer)) return ooklaBonusSpecFor(layer);

  // MAAPARCEL-HOOK (#491): maaparcel spec lives in ./layers_maaparcel
  // (INERT — polygons only, never evaluated).
  const maaparcel = bonusSpecForMaaParcel(layer);
  if (maaparcel) return maaparcel;

  // EELIS-HOOK (#488): nature-polygon specs live in ./layers_eelis (INERT —
  // polygons only, never evaluated).
  const eelis = bonusSpecForEelis(layer);
  if (eelis) return eelis;

  // PLANKTPR-HOOK (#492): designated-use spec lives in ./layers_planktpr.
  const planktpr = bonusSpecForPlanktpr(layer);
  if (planktpr) return planktpr;

  // ASUMEDIA-HOOK (#495): per-asum spec lives in ./layers_asumedia
  // (INERT — empty set, never evaluated).
  const asumedia = bonusSpecForAsumedia(layer);
  if (asumedia) return asumedia;
  // PAASTE-HOOK (#493): paaste spec lives in ./layers_paaste.
  if (isPaasteLayerId(layer)) return paasteBonusSpecFor(layer);
  // GBFS-HOOK (#688): gbfs spec lives in ./layers_p4_gbfs.
  if (isGbfsLayerId(layer)) return gbfsBonusSpecFor(layer);
  // SKIS-HOOK (#692): skis spec lives in ./layers_p4_skis.
  if (isSkisLayerId(layer)) return skisBonusSpecFor(layer);
  // HARNO-HOOK (#687): harno spec lives in ./layers_p4_harno.
  if (isHarnoLayerId(layer)) return harnoBonusSpecFor(layer);
  // VIIRS-HOOK (#719): viirs spec lives in ./layers_p4_viirs.
  if (isViirsLayerId(layer)) return viirsBonusSpecFor(layer);
  // OUTAGE-HOOK (#729): outage spec lives in ./layers_p4_outage.
  if (isOutageLayerId(layer)) return outageBonusSpecFor(layer);
  // GENV-HOOK (#124): environmental-exposure proxy specs live in ./layers_genv.
  if (layer in GENV_DECAY_KM) return genvBonusSpec(layer as GenvLayerId);
  // TRANSITCONN-HOOK: GTFS connectivity + travel-speed spec lives in ./layers_transitconn.
  if (isTransitconnLayerId(layer)) return transitconnBonusSpec(layer);
  throw new Error(`unknown layer: ${layer}`);
}

/**
 * Goodness 0..100 by nearest-feature distance (exponential decay).
 * Null when there are no features — the caller must show "no data",
 * never a faked zero.
 */
export function goodnessAt(
  lat: number,
  lon: number,
  points: LayerPoint[],
  layer: LayerId = "parks",
): number | null {
  if (points.length === 0) return null;
  // CARFRICTION-HOOK (#829): sparse-kind inverted nearby-count (never
  // exponential proximity falloff).
  if (isCarfrictionLayerId(layer)) {
    return carfrictionAt(lat, lon, points);
  }
  let best = Infinity;
  let nearest: LayerPoint | null = null;
  for (const p of points) {
    const d = haversineKm(lat, lon, p.lat, p.lon);
    if (d < best) {
      best = d;
      nearest = p;
    }
  }
  // G06B-HOOK (#139): inverse ("avoid") layers score 100·(1−2^(−d/half)):
  // 0 on top of a feature, 50 at half km, →100 far away. Mirrors the
  // walk-raster stamp (batch_g06b_heritage.py) and the buildScoredField
  // branch, so the Euclidean fallback agrees with the raster about
  // direction (near wood = low fire-safety score).
  // G05D-HOOK (#164): strsat rides the same inverse branch (near mapped
  // beds = saturated = low score).
  // ACCBLACK-HOOK (#490): accblack is avoid-kind (red on blackspots).
  if (isGroup06BAvoidLayer(layer) || isGroup05DAvoidLayer(layer) || isAccBlackLayerId(layer)) {
    const half = (bonusSpecFor(layer) as AvoidSpec).half;
    return Math.round(100 * (1 - Math.pow(2, -best / half)));
  }
  // OOKLA-HOOK (#489): nearest-tile download bands (ookla fixed /
  // mobile) — the band of the nearest QUALIFYING tile centroid within
  // the hard radius (mirrors ooklaTileAt / the dims_p4_ookla scorer),
  // never the exponential proximity falloff (a fast tile 900 m out
  // does not decay — the whole square shares its band; past the
  // radius is unknown, never a faked low score).
  if (isOoklaLayerId(layer)) {
    const spec = ooklaBonusSpecFor(layer);
    return ooklaTileAt(lat, lon, points, spec.radiusM, spec.minTests)?.band ?? null;
  }
  const spec = bonusSpecFor(layer);
  if (spec.kind === "dbands") {
    const distM = best * 1000;
    if (distM > spec.radiusM) return null;
    for (const [edgeM, edgeBand] of spec.edges) {
      if (distM <= edgeM) return edgeBand;
    }
    return null;
  }
  if (spec.kind === "qbands") {
    const distM = best * 1000;
    if (distM > spec.radiusM) return null;
    const q = nearest?.q;
    return typeof q === "number" && Number.isFinite(q) ? q : null;
  }
  return Math.round(100 * Math.exp(-best / DECAY_KM[layer]));
}

export const OVERPASS_URL = "https://overpass-api.de/api/interpreter";

/** Where the map points came from (shown next to the map). */
export type LayerProvenance = "live" | "cache" | "stale" | "snapshot" | "empty" | "demo";

/**
 * Pre-scored transit walk-access grid (see scripts/build-walk-raster.py):
 * uint8 base64 scores 0..100 over the snapshot bbox, 255 = unknown.
 * Scores are FINAL (saturation + mode kicker baked); the client renders
 * and bilinear-samples but never recomputes.
 */
export interface WalkRasterDoc {
  cols: number;
  rows: number;
  bbox: BBoxLike;
  /** Wire key is snake_case (Python builder), like minlon/minlat. */
  step_m: number;
  /** Saturation midpoint (area/trips kinds); null for variety (schools). */
  half: number | null;
  sigma: number;
  /** Variety ladder (schools); 0 for area/trips kinds. */
  per: number;
  cap: number;
  unknown: number;
  dtype: string;
  data: string;
}

/** How transit distances were measured for this response. */
export type TransitDistance = "walk" | "euclidean";

export interface LayerFetchResult {
  points: LayerPoint[];
  /** False => points are labeled demo fallback, not live data. */
  live: boolean;
  provenance: LayerProvenance;
  /** ms since the upstream fetch; null for demo fallback. */
  ageMs: number | null;
  /** Walk raster for transit; null for other layers or when degraded. */
  raster: WalkRasterDoc | null;
  distance: TransitDistance;
  /**
   * OUTAGE-RELIABILITY-HOOK (#780): raw `reliability` payload off the
   * outage route (the 28-day window; validated + formatted by
   * outageHistoryStatus, never trusted blindly). Absent (undefined)
   * on every other layer and on demo fallback.
   */
  reliability?: unknown;
}

/** Validate a raster doc shape; the payload itself is decoded client-side. */
export function cleanRaster(p: unknown): WalkRasterDoc | null {
  if (typeof p !== "object" || p === null) return null;
  const d = p as Record<string, unknown>;
  const { cols, rows, bbox, half, sigma, per, cap, unknown, dtype, data } = d;
  // Wire key is step_m (Python builder); the interface mirrors the wire.
  const step_m = d.step_m;
  if (!Number.isInteger(cols) || !Number.isInteger(rows)) return null;
  const c = cols as number;
  const r = rows as number;
  if (c <= 0 || r <= 0 || c * r > 50_000_000) return null;
  if (typeof bbox !== "object" || bbox === null) return null;
  const b = bbox as Record<string, unknown>;
  for (const k of ["minlon", "minlat", "maxlon", "maxlat"]) {
    if (typeof b[k] !== "number" || !Number.isFinite(b[k])) return null;
  }
  const bb = bbox as BBoxLike;
  if (bb.minlon >= bb.maxlon || bb.minlat >= bb.maxlat) return null;
  for (const n of [step_m, sigma, unknown, per, cap]) {
    if (typeof n !== "number" || !Number.isFinite(n)) return null;
  }
  if (half !== null && (typeof half !== "number" || !Number.isFinite(half))) return null;
  if (dtype !== "uint8" || unknown !== 255) return null;
  if (typeof data !== "string" || data.length === 0) return null;
  return {
    cols: c,
    rows: r,
    bbox: bb,
    step_m: step_m as number,
    half: half as number | null,
    sigma: sigma as number,
    per: per as number,
    cap: cap as number,
    unknown: 255,
    dtype: "uint8",
    data,
  };
}

type FetchImpl = (
  input: string,
) => Promise<{ ok: boolean; json: () => Promise<unknown> }>;

/**
 * Stable cache key for a layer+bbox: bbox rounded to ~1 km so float noise
 * and tiny pans share entries. Generic scheme — future parameters reuse it
 * as `<source>-v1:<id>:<rounded bbox>`.
 */
/**
 * Snap a view bbox outward to a coarse tile grid so nearby views share one
 * cache entry (and one upstream request): panning inside a tile refetches
 * nothing, and tile queries stay small enough to dodge result caps.
 */
export function snapBBoxForCache(bbox: BBoxLike, step = 1): BBoxLike {
  return {
    minlon: Math.floor(bbox.minlon / step) * step,
    minlat: Math.floor(bbox.minlat / step) * step,
    maxlon: Math.ceil(bbox.maxlon / step) * step,
    maxlat: Math.ceil(bbox.maxlat / step) * step,
  };
}

/**
 * View bbox -> upstream query tile: zoomed views snap to shared 1° tiles
 * (small queries, shared cache); large stable views (country default)
 * pass through exact so their existing cache entries keep hitting and
 * are never inflated into heavier queries.
 */
/**
 * Per-view score window for a raster layer (8x metro cells composited
 * server-side). Grid targets ~12 m cells, clamped to 64..512 per side,
 * with a 20% margin covering the heatmap's 15% edge padding. Null on any
 * failure: the caller falls back to the points splat.
 */
export async function fetchWindow(
  layer: LayerId,
  view: BBoxLike,
  fetchImpl: typeof fetch = fetch,
): Promise<WalkRasterDoc | null> {
  // P4-031-HOOK (#484): bands layers have no raster master by decision
  // (SENSCOM_NO_RASTER) — skip the window fetch so the map goes
  // straight to the points-splat band kernel instead of a designed 500
  // (which only litters the console; the fallback renders identically).
  // OOKLA-HOOK (#489): tileband layers have no raster master by
  // decision (OOKLA_NO_RASTER) — same skip, same reason.
  if (bonusSpecFor(layer).kind === "bands") return null;
  if (bonusSpecFor(layer).kind === "tileband") return null;

  // MAAPARCEL-HOOK (#491): maaparcel has no raster master by decision
  // (polygons only — the sidecar carries the data). Skip the window
  // fetch for the same reason: a designed 500 only litters the console.
  if (isPolygonOnlyMaaLayer(layer)) return null;
  // STATELAND-HOOK (#615): stateland has no raster master by decision
  // (polygons only — the sidecar carries the data). Same skip, same
  // reason.
  if (isStatelandPolygonOnlyLayer(layer)) return null;
  // DRAINAGE-HOOK (#616): drainage has no raster master by decision
  // (polygons only — the sidecar carries the data). Same skip, same
  // reason.
  if (isMaaparandusPolygonOnlyLayer(layer)) return null;
  // 808-HOOK (#808): dropped a duplicated isStatelandPolygonOnlyLayer
  // guard on this line (dead second condition, same predicate twice).
  // SOIL-HOOK (#617): soil has no raster master by decision
  // (polygons only — the viewport proxy carries the data). Same skip,
  // same reason.
  if (isSoilPolygonOnlyLayer(layer)) return null;
  // ETAK-HOOK (#618): etak has no raster master by decision
  // (polygons only — the viewport proxy carries the data). Same skip,
  // same reason.
  if (isEtakPolygonOnlyLayer(layer)) return null;
  // RELIEF-HOOK (#619): relief has no raster master by decision
  // (tint only — the grid sidecar carries the data). Same skip,
  // same reason.
  if (isReliefTasteOnlyLayer(layer)) return null;
  // CANOPY-HOOK (#620): canopy has no raster master by decision
  // (tint only — the grid sidecar carries the data). Same skip,
  // same reason.
  if (isCanopyTasteOnlyLayer(layer)) return null;
  // BUILDINGS-HOOK (#621): buildings has no raster master by decision
  // (tint only — the grid sidecar carries the data). Same skip,
  // same reason.
  if (isBuildingsTasteOnlyLayer(layer)) return null;
  // DENSITY-HOOK (#622): density has no raster master by decision
  // (squares only — the areas sidecar carries the data). Same skip,
  // same reason.
  if (isDensityTasteOnlyLayer(layer)) return null;
  // SEVESO-HOOK (#613): seveso has no raster master by licence decision
  // (polygons only — the sidecar carries the data). Same skip, same
  // reason.
  if (isSevesoPolygonOnlyLayer(layer)) return null;
  // FOREST-HOOK (#624): forest has no raster master by decision
  // (polygons only — the areas sidecar carries the data). Same skip,
  // same reason.
  if (isForestPolygonOnlyLayer(layer)) return null;
  // NOISE-HOOK (#625): noise has no raster master by decision
  // (polygons only — the areas sidecar carries the data). Same skip,
  // same reason.
  if (isNoisePolygonOnlyLayer(layer)) return null;
  // HARBOUR-HOOK (#627): harbour has no raster master by decision
  // (points + fills — the areas sidecar carries the data). Same skip,
  // same reason.
  if (isHarbourLayerId(layer)) return null;
  // KPO-HOOK (#626): kpo has no raster master by decision
  // (polygons only — the areas sidecar carries the data). Same skip,
  // same reason.
  if (isKpoPolygonOnlyLayer(layer)) return null;
  // DELAY-HOOK (#629): delay has no raster master by decision
  // (polygons only — the areas sidecar carries the data). Same skip,
  // same reason.
  if (isDelayPolygonOnlyLayer(layer)) return null;
  // QUARRY-HOOK (#614): quarry has no raster master by decision
  // (polygons only — the sidecar carries the data). Same skip, same
  // reason.
  if (isQuarryPolygonOnlyLayer(layer)) return null;

  // TERVISE-HOOK (#494): qbands layers have no raster master by decision
  // (TERVISE_NO_RASTER) — same skip for the quality kernel.
  if (bonusSpecFor(layer).kind === "qbands") return null;
  // SPORT-HOOK (#607): dbands layers have no raster master by decision
  // (SPORT_NO_RASTER) — same skip for the distance kernel.
  if (bonusSpecFor(layer).kind === "dbands") return null;
  // FIXIT-HOOK (#623): pins layers have no raster master by decision
  // (FIXIT_NO_RASTER — markers only, no field to stamp). Skip the
  // window fetch so the map goes straight to the markers instead of
  // a designed 500 (which only litters the console).
  if (bonusSpecFor(layer).kind === "pins") return null;
  // 807-HOOK (#807): zones layers have no raster master by decision (sidecar/viewport polygons carry the data).
  if (bonusSpecFor(layer).kind === "zones") return null;
  try {
    const spanM = (view.maxlon - view.minlon) * 57300;
    const latM = (view.maxlat - view.minlat) * 110570;
    const cols = Math.min(512, Math.max(64, Math.round(spanM / 12)));
    const rows = Math.min(512, Math.max(64, Math.round(latM / 12)));
    const padLon = (view.maxlon - view.minlon) * 0.2;
    const padLat = (view.maxlat - view.minlat) * 0.2;
    const q = new URLSearchParams({
      minlon: String(view.minlon - padLon),
      minlat: String(view.minlat - padLat),
      maxlon: String(view.maxlon + padLon),
      maxlat: String(view.maxlat + padLat),
      cols: String(cols),
      rows: String(rows),
    });
    const res = await fetchImpl(`/api/layers/${layer}/window?${q}`);
    if (!res.ok) return null;
    return cleanRaster(await res.json());
  } catch {
    return null;
  }
}

/** One park polygon (prefilter box, hectares, outer rings). */
export interface ParkOutline {
  b: [number, number, number, number];
  a: number;
  r: number[][][];
}

function isOutline(v: unknown): v is ParkOutline {
  const p = v as Partial<ParkOutline>;
  return (
    Array.isArray(p?.b) &&
    p.b.length === 4 &&
    p.b.every((n) => typeof n === "number" && Number.isFinite(n)) &&
    typeof p?.a === "number" &&
    Number.isFinite(p.a) &&
    Array.isArray(p?.r) &&
    p.r.every(
      (ring) =>
        Array.isArray(ring) &&
        ring.length >= 3 &&
        ring.every(
          (pt) =>
            Array.isArray(pt) &&
            pt.length === 2 &&
            pt.every((n) => typeof n === "number" && Number.isFinite(n)),
        ),
    )
  );
}

/**
 * Park polygon outlines for drawing boundaries on the parks layer.
 * Null on any failure: outlines are a visual aid, never load-bearing.
 */
export async function fetchParkAreas(
  fetchImpl: typeof fetch = fetch,
): Promise<ParkOutline[] | null> {
  try {
    const res = await fetchImpl("/api/layers/parks/areas");
    if (!res.ok) return null;
    const body: unknown = await res.json();
    if (!body || typeof body !== "object" || !Array.isArray((body as { areas: unknown }).areas)) {
      return null;
    }
    return (body as { areas: unknown[] }).areas.filter(isOutline).map((p) => {
      const o = p as ParkOutline;
      return { b: o.b, a: o.a, r: o.r };
    });
  } catch {
    return null;
  }
}

export function tileForView(bbox: BBoxLike): BBoxLike {
  if (bbox.maxlon - bbox.minlon >= 2 || bbox.maxlat - bbox.minlat >= 2) {
    return bbox;
  }
  return snapBBoxForCache(bbox);
}

export function layerCacheKey(layer: LayerId, bbox: BBoxLike): string {
  const r = (n: number) => n.toFixed(2);
  return `overpass-v1:${layer}:${r(bbox.minlon)},${r(bbox.minlat)},${r(bbox.maxlon)},${r(bbox.maxlat)}`;
}

function cleanTags(p: unknown): Record<string, string> | undefined {
  const tags = (p as Partial<LayerPoint>)?.tags;
  if (typeof tags !== "object" || tags === null || Array.isArray(tags)) return undefined;
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(tags)) {
    if (typeof v === "string") out[k] = v;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}

function isPoint(p: unknown): p is LayerPoint {
  const q = p as Partial<LayerPoint>;
  return (
    typeof q?.lat === "number" &&
    typeof q?.lon === "number" &&
    Number.isFinite(q.lat) &&
    Number.isFinite(q.lon)
  );
}

/** Validate one point-like value; shared by the proxy client and the snapshot loader. */
export function cleanTrips(p: unknown): number | undefined {
  const t = (p as Partial<LayerPoint>)?.t;
  if (typeof t !== "number" || !Number.isFinite(t) || t < 0) return undefined;
  return t;
}

function cleanArea(p: unknown): number | undefined {
  const a = (p as Partial<LayerPoint>)?.a;
  if (typeof a !== "number" || !Number.isFinite(a) || a < 0) return undefined;
  return a;
}

// TERVISE-HOOK (#494): quality band passes through like trips/area
// (0..100 coarse grade; absent/non-finite stays quality-NULL, never a
// faked middle).
function cleanQuality(p: unknown): number | undefined {
  const q = (p as Partial<LayerPoint>)?.q;
  if (typeof q !== "number" || !Number.isFinite(q) || q < 0 || q > 100) return undefined;
  return q;
}

export function toPoint(p: unknown): LayerPoint | null {
  if (!isPoint(p)) return null;
  const tags = cleanTags(p);
  const t = cleanTrips(p);
  const a = cleanArea(p);
  const q = cleanQuality(p);
  const pt: LayerPoint = { lat: p.lat as number, lon: p.lon as number };
  if (tags) pt.tags = tags;
  if (t !== undefined) pt.t = t;
  if (a !== undefined) pt.a = a;
  if (q !== undefined) pt.q = q;
  return pt;
}

/**
 * Layer points via our server proxy (`/api/layers`), which serves the local
 * 2026-09-12 snapshot. Any proxy failure resolves to honestly-labeled
 * demo fallback points — transport errors are never presented as data.
 */
export async function fetchLayerPoints(
  layer: LayerId,
  bbox: BBoxLike,
  fetchImpl: FetchImpl = fetch as unknown as FetchImpl,
): Promise<LayerFetchResult> {
  const fallback = LAYERS.find((l) => l.id === layer)?.fallbackPoints ?? [];
  const toDemo = (): LayerFetchResult => ({
    points: fallback,
    live: false,
    provenance: "demo",
    ageMs: null,
    raster: null,
    distance: "euclidean",
  });
  try {
    const q = new URLSearchParams({
      minlon: String(bbox.minlon),
      minlat: String(bbox.minlat),
      maxlon: String(bbox.maxlon),
      maxlat: String(bbox.maxlat),
    });
    const res = await fetchImpl(`/api/layers/${layer}?${q.toString()}`);
    if (!res.ok) return toDemo();
    const body = (await res.json()) as {
      points?: unknown;
      provenance?: unknown;
      ageMs?: unknown;
      raster?: unknown;
      distance?: unknown;
      reliability?: unknown;
    };
    if (!Array.isArray(body?.points)) return toDemo();
    const points: LayerPoint[] = [];
    for (const p of body.points) {
      const clean = toPoint(p);
      if (clean) points.push(clean);
    }
    if (body.provenance === "demo") return toDemo();
    if (
      body.provenance !== "live" &&
      body.provenance !== "cache" &&
      body.provenance !== "stale" &&
      body.provenance !== "snapshot" &&
      body.provenance !== "empty"
    ) {
      return toDemo();
    }
    const raster = cleanRaster(body.raster);
    return {
      points,
      live: true,
      provenance: body.provenance,
      ageMs: typeof body.ageMs === "number" ? body.ageMs : null,
      raster,
      distance: raster && body.distance === "walk" ? "walk" : "euclidean",
      // OUTAGE-RELIABILITY-HOOK (#780): pass the raw reliability
      // payload through untouched (validation + formatting live in
      // outageHistoryStatus; only the outage route ever sends it).
      reliability: body.reliability,
    };
  } catch {
    return toDemo();
  }
}

/** Sampled goodness grid for the map; [] when there is nothing to score. */
export function layerHexes(
  layer: LayerId,
  points: LayerPoint[],
  bbox: BBoxLike,
  step = 0.1,
): LayerHex[] {
  if (points.length === 0) return [];
  const out: LayerHex[] = [];
  for (let iy = 0, lat = bbox.minlat + step / 2; lat < bbox.maxlat; iy++, lat += step) {
    for (let ix = 0, lon = bbox.minlon + step / 2; lon < bbox.maxlon; ix++, lon += step) {
      const score = goodnessAt(lat, lon, points, layer);
      if (score === null) continue;
      out.push({ h3: `${layer}-${ix}:${iy}`, score_goodness: score, lon, lat });
    }
  }
  return out;
}
