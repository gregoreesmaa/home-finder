# Tallinn Pearl Discovery Map — Design Spec

**Date:** 2026-12-16
**Goal:** Highlight objectively (and subjectively) great places in Tallinn to live — surfacing hidden local "pearls" (like Tondi, Kitseküla, Lilleküla, Pelgulinn, Sikupilli) where multiple advantages quietly converge — on a clean, map-first discovery interface.

## 1. User Intent & Anti-Goals
- **Primary flow:** Open `/` directly onto a Tallinn map, tweak a **few** meaningful preference dials (not 115 raw sliders), and visually spot local pockets ("pearls") that match both objective fundamentals and personal trade-offs.
- **Discovery first, listings later:** Real-estate listings move to `/listings` (kept intact for future overlay onto the discovery map). The 170+ raw single-layer explorer stays at `/layers`, and the power-user 115-slider aggregate view stays accessible at `/layers/aggregate`.
- **Visual surface (User Choice — Option B):** Pure high-contrast micro-grid heatmap + rich hover/click breakdown (no auto-detected pearl pins or ranking sidebar cluttering the map).
- **Anti-goals:**
  - Monotonous orange/flat average when zoomed into Tallinn.
  - Burying real local hubs under 100+ niche/citywide-flat layers (church bells, seagulls, antiques, 3 air stations, macro climate).
  - Treating major roads / rail hubs purely as penalties (the "Tondi Paradox": 150–400 m off a major road/rail/tram hub is a mobility *plus*, whereas 0–75 m directly on the curb/track is a noise/exhaust *penalty*).

## 2. Scoring Architecture (7-Pillar Hierarchical + Pearl Synergy)

Synthesized from 20 research studies (10 Tallinn-specific + 10 global):

### A. Objective Baseline Floor (Always Active)
Hard environmental hazards & dealbreakers that penalize a cell regardless of personal preferences:
- Seveso III hazard zones (`seveso`), flood zones (`floodzone`), extreme noise (`noise` / curb arterial), severe industrial/brownfield/odor proximity (`industprox`, `brownsoil`, `odorsrc`).
- Applied as a multiplicative/floor damper so no subjective preference can paint a Seveso or flood hazard bright green.

### B. 7 Tunable Preference Pillars (Hierarchical Roll-Up)
Each pillar aggregates only high-contrast intra-Tallinn layers (omitting citywide-flat layers like `kliima_*`, `ohuseire`, `viirs`, `outage` and micro-trivia), normalized to `0..100` *per pillar* before combining — preventing 25-layer categories from drowning 4-layer categories:

1. **Ühistransport ja ühenduvus (Multimodal Transit & Connectivity)**
   - Core layers: `transit`, `gtfsstops`, `busmesh`, `delay-morning`/`delay-evening`, `shed-15-peak`.
   - **Tondi Paradox & Hub Synergy:** Rewards multimodal convergence (high scores across distinct transit/access layers simultaneously) while keeping curb-adjacent nuisance separated into Pillar 4.
2. **Igapäevaelu ja teenused (Daily Essentials & Third Places)**
   - Core layers: `grocery`, `dailyshop`, `poi_pharmacy`, `medre_gp`, `healthcare`, `thirdplace`, `culture`, `postal`/`poi_post` (parcel lockers), `libraries`, `sport_hall`/`sport_pool`.
   - **Diminishing-return diversity:** Rewards having *distinct* daily pillars covered within 5–10 min walk rather than 20 bars on one street.
3. **Rohelus, rajad ja vesi (Green, Trails & Waterfront)**
   - Core layers: `parks`, `tervise` (*terviserajad*), `shoredist`, `forest`, `trailprivacy`, `sport_field`.
4. **Vaikus, õhk ja unekvaliteet (Quiet, Clean Air & Sleep Hygiene)**
   - Core layers: `noise`, `commbleed`, `industprox`, `odorsrc`, `darkness` (balanced with safety), `carfriction` / arterial curb buffer.
5. **Tänavaruum, valgus ja mikrokliima (Streetscape, Sunlight & Micro-Climate)**
   - Core layers: `daylight`, `dayopen`, `skyview`, `windtunnel`, `heritage`, `drainage`, `vernalpool`, `fishbowl`.
6. **Pere, turvalisus ja stabiilsus (Family, Safety & Stability)**
   - Core layers: `schools`, `ehis_school`, `ehis_kindergarten`, `manguvaljakud`, `safety`, `roadsafety`, `accblack`, `strsat` (low Airbnb/STR turnover), `ehitus` (low active construction disruption).
7. **Liikumisviis ja igapäevamugavus (Walk & Bike vs. Car & Friction)**
   - Core layers: `walkability`, `pedinfra`, `cycling`, `blockwalk`, `parking`, `fiber`, `ookla_fixed`.
   - Exposes a clean **Walk & Bike** weight alongside a **Car & Parking** toggle/weight so car-free urbanites and drivers can both tune accurately.

### C. Pearl Convergence Bonus & Visual Contrast
- Combine the 7 normalized pillars via weighted average + a **Pearl Synergy boost** (`+λ` for each pillar scoring ≥70 at that cell), so spots where 4–6 pillars converge simultaneously (like Tondi, Kitseküla, Lilleküla, Pelgulinn, Sikupilli) visually pop above single-axis spots.
- Percentile-calibrated (`p5`–`p95`) high-contrast Red → Amber → Emerald color ramp with restrained viewport-relative disagreement tint and blue open-water mask.
- **5 One-Click Presets:** *Tasakaalus (Tallinn)*, *Ühistransport ja pärlid (Tondi-stiil)*, *Pere lastega*, *Autovaba kesklinn*, *Vaikne ja roheline*.

## 3. Discovery UX on `/` (Option B — Pure Heatmap + Rich Inspector)
- **Full-bleed Tallinn map** centered on Tallinn (`[24.7536, 59.4370], zoom 11.4`) with `?c=lon,lat,z` URL deep-link sync and quick-focus buttons (*Tallinn*, *Kesklinn*, *Kristiine / Tondi*, *Põhja-Tallinn*, *Nõmme*, *Pirita*).
- **Compact collapsible side panel** with:
  - 5 preset chips
  - 7 clean pillar sliders (with quick on/off checkboxes & reset)
  - Optional "Pärli-sünergia" (Pearl Synergy) strength toggle
  - Links to `/layers` (170+ raw layers), `/layers/aggregate` (all-layer expert view), and `/listings` (real-estate listings, saved for later).
- **Hover tooltip:** Instant score (`0..100`) + top 2 strengths (`+`) + top warning (`−`).
- **Click-anywhere "Miks see koht?" (Why this spot?) Inspector Card:**
  - All 7 pillar scores plotted as clean horizontal bars **compared against the visible Tallinn median** (`+18 vs mediaan` / `−12 vs mediaan`).
  - **Regret / Hazard Warnings** (explicit flags if noise, flood, Seveso, STR/Airbnb saturation, construction permits, or parking strain are elevated at that exact cell).
  - **Pin & Compare (up to 3 spots):** Click "Kinnita võrdluseks" to pin a spot and compare 2–3 Tallinn pockets side-by-side across all 7 pillars!

## 4. Data Sources
- Local snapshot directory (`HF_SNAPSHOT_DIR` / `C:\Users\grego\hf-data/...` synced from Mac).
- Live Raspberry Pi (`pole` at `192.168.50.178:8001` via SSH tunnel `POLE_BASE_URL=http://127.0.0.1:18001`).
- Live OSM / Overpass fallback via Next.js server cache (`apps/web/lib/server/fileCache.ts`).
