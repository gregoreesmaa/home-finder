# home-finder

Tallinn & Estonia livability and housing explorer. Combines listing ranking with high-resolution spatial layers across Tallinn and Estonia on an interactive MapLibre map.

## Views

- **`/`** — Ranked listings combining livability fit and price fairness (`combined = 0.6 * livability_norm + 0.4 * deal_norm`), with map heatmap and tradeoff hints.
- **`/layers`** — Single-layer explorer with 170+ spatial livability dimensions (transit, noise, air quality, schools, green space, broadband, outages, hazards, and more).
- **`/layers/aggregate`** — Combined multi-layer agreement heatmap (green / red / orange agreement zones) with Tallinn buyer presets and custom layer weighting.

## Architecture

- **`apps/web`** — Next.js + MapLibre GL + deck.gl frontend and API routes (`@home-finder/web`), Vitest unit tests, and Playwright E2E tests.
- **`services/scoring`** — FastAPI scoring service, listing adapters, and dimension/data modules (`pytest` test suite).
- **`packages/shared`** — Shared TypeScript ranking contract and types (`@home-finder/shared`) mirrored by the scoring API.
- **`pole/`** — Always-on Raspberry Pi harvester replica (`api.py`, cron wrappers, `bootstrap.sh`, and drift/API tests) serving live tables (e.g., DATEX traffic and power outages).
- **`db/init.sql`** — PostGIS schema (`listings`, `area_scores`).

## Local Setup (Windows, macOS, Linux)

### Prerequisites

- Node.js 20+ and npm
- Python 3.11+ with `pytest` (for scoring tests)
- Docker / Docker Desktop (optional, for full stack via Compose)

### Install & Run Web App

```bash
npm ci
npm run dev --workspace @home-finder/web
```

The web app runs on `http://localhost:3000`.

### Map Snapshot Data (`HF_SNAPSHOT_DIR`)

Spatial layers read raster masters and sidecar files from a local snapshot directory (default `~/hf-data/<date>`, e.g. `~/hf-data/2026-09-12`).

- **macOS / Linux:**
  ```bash
  export HF_SNAPSHOT_DIR="$HOME/hf-data/2026-09-12"
  ```
- **Windows (PowerShell):**
  ```powershell
  $env:HF_SNAPSHOT_DIR = "$env:USERPROFILE\hf-data\2026-09-12"
  ```

### Live Pole Tunnel (Optional)

To connect local dev or Docker Compose to live tables hosted on the harvest Pi (`pole`), open an SSH tunnel:

```bash
ssh -L 18001:127.0.0.1:8001 gregor@192.168.50.178
```

Local `next dev` connects to `http://127.0.0.1:18001`; Docker Compose reaches the host tunnel via `http://host.docker.internal:18001` (override with `POLE_BASE_URL` if needed).

### Docker Compose

Runs PostGIS (`db`), FastAPI (`scoring` on `:8000`), and Next.js (`web` on `:3000`):

```bash
docker compose up --build
```

The `web` service mounts `${HF_DATA_DIR:-${HOME:-${USERPROFILE}}/hf-data}` into `/root/hf-data:ro`. Set `HF_DATA_DIR` to override the host snapshot root on any OS.

## Testing & Verification

```bash
npm test                                    # Web & shared unit tests (Vitest via Turbo)
npm run test:python                         # Scoring Python tests (cross-platform python3/python)
npm run typecheck                           # TypeScript typecheck
npm run lint                                # ESLint
npm run test:e2e --workspace @home-finder/web  # Playwright E2E tests
```
