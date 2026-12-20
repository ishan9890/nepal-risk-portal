# Nepal Ward-Level Disaster, Flood & Urban Risk Intelligence Portal

An interactive web portal that maps flood, landslide and earthquake risk down to the ward level across Nepal. It combines spatial boundaries, historical disaster records, live rainfall forecasts and a bilingual AI preparedness brief for each ward.

> **Status: work in progress.** The map, spatial API, weather, drawer, risk sliders and incident sync work. The AI copilot, citizen reporting, admin triage and offline mode are not built yet. See [Project status](#project-status).

> **Data warning:** the administrative boundaries are real (see [Data sources and data quality](#data-sources-and-data-quality)), but the risk scores and most documents are still **synthetic placeholders** for development. Nothing here is an official risk assessment. Do not use it for real emergency decisions.

---

## Table of contents

1. [Project status](#project-status)
2. [Tech stack](#tech-stack)
3. [Architecture](#architecture)
4. [Project structure](#project-structure)
5. [Prerequisites](#prerequisites)
6. [Setup from scratch](#setup-from-scratch)
7. [Environment variables](#environment-variables)
8. [Running the app](#running-the-app)
9. [API reference](#api-reference)
10. [Database schema](#database-schema)
11. [Data sources and data quality](#data-sources-and-data-quality)
12. [Testing and verification](#testing-and-verification)
13. [Troubleshooting](#troubleshooting)
14. [Security notes](#security-notes)
15. [Roadmap](#roadmap)

---

## Project status

| Area | Status |
|---|---|
| Supabase database with PostGIS and pgvector | Done |
| Models and Alembic migration (5 tables) | Done |
| Idempotent seed script (risk profiles, sample incidents) | Done |
| FastAPI spatial endpoints (list, locate, detail) | Done |
| Open-Meteo rainfall endpoint with caching | Done |
| BIPAD incident sync with offline fallback | Done |
| Backend tests (`pytest`) | Done |
| Next.js app and MapLibre choropleth map | Done |
| Ward Intelligence Drawer (rainfall, terrain, incident chart) | Done |
| Interactive risk weight sliders | Done |
| Embeddings service, sample documents, vector search | Code written, being verified |
| Bilingual AI ward brief (`POST /api/v1/ai/ward-brief`) | Done |
| AI preparedness brief in the Ward Intelligence Drawer | Done |
| Province to ward drill-down | Not started |
| Citizen hazard reporting with deduplication and AI triage | Not started |
| Admin triage dashboard | Not started |
| PWA offline mode | Not started |
| Real boundary data (Survey Department COD-AB and OpenStreetMap wards) | Done |
| Docker Compose setup | Not started |
| Deployment | Not started |

---

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (App Router), TypeScript, Tailwind CSS, MapLibre GL JS v4, Recharts, Inter and Noto Sans Devanagari fonts |
| Backend | FastAPI, Python 3.12, SQLAlchemy 2.0 (async), GeoAlchemy2, Pydantic v2, pydantic-settings |
| Database | PostgreSQL with PostGIS and pgvector, hosted on Supabase |
| Migrations | Alembic |
| External data | Open-Meteo (forecast), BIPAD Portal (incidents) |
| AI | Google Gemini: embeddings for retrieval, generation for the grounded ward brief |
| Testing | pytest, httpx |

Planned but not yet used: Redis with a job worker, MinIO or Supabase Storage for photos, Docker Compose.

---

## Architecture

```
 Browser (Next.js, localhost:3000)
   |  MapLibre map, drawer, sliders
   |  fetch() over HTTP
   v
 FastAPI (localhost:8000)  --->  Open-Meteo (rainfall forecast)
   |                       --->  Gemini API (embeddings, ward brief)
   |  async SQL
   v
 Supabase PostgreSQL
   - PostGIS: polygons, ST_DWithin, ST_AsGeoJSON
   - pgvector: embeddings for document search

 Offline/batch scripts (backend/etl):
   import_boundaries.py, seed.py, sync_bipad.py, seed_docs.py  --->  same database
```

Design decisions worth knowing:

- **The browser never talks to the database.** It calls the API, which holds the credentials.
- **Risk scores are recomputed in the browser.** Each ward stores six 0-to-1 indicators. The weighted average is computed client-side so the sliders respond instantly.
- **Spatial lookups use a tolerance.** `ST_DWithin(..., 0.00001)` (about 1 metre) is used instead of exact containment, so points on a shared edge still resolve to a ward.
- **External services fail gracefully.** Weather is cached for 30 minutes and returns `503` if unreachable; the drawer shows "unavailable" without breaking. The BIPAD sync falls back to bundled sample data.

---

## Project structure

```
nepal-risk-portal/
├── README.md
├── .gitignore
├── backend/
│   ├── requirements.txt
│   ├── pytest.ini
│   ├── alembic.ini
│   ├── .env.example
│   ├── alembic/                 # migrations
│   ├── app/
│   │   ├── main.py              # FastAPI app, CORS, routers
│   │   ├── config.py            # typed settings from .env
│   │   ├── session.py           # async engine and session dependency
│   │   ├── db.py                # SQLAlchemy Base
│   │   ├── models.py            # 5 tables
│   │   ├── routers/             # health, admin_units, weather, documents
│   │   └── services/            # weather.py, embeddings.py
│   ├── data/raw/                # downloaded boundary sources (not in git)
│   ├── etl/
│   │   ├── import_boundaries.py # real provinces, districts, palikas and wards
│   │   ├── seed.py              # risk profiles, sample incidents
│   │   ├── sync_bipad.py        # real incidents with fallback
│   │   └── seed_docs.py         # embed and store sample documents
│   ├── seed_data/               # admin_hierarchy.json, incidents.json, drr_documents.json
│   └── tests/
└── frontend/
    ├── package.json
    └── src/
        ├── app/                 # layout.tsx, page.tsx, globals.css
        ├── components/          # MapShell, RiskMap, WardDrawer, WeightPanel
        └── lib/                 # api.ts (types, fetch helper), risk.ts (scoring)
```

---

## Prerequisites

- **Git** and a GitHub account
- **Python 3.12 or newer** (3.10 is too old for this project)
- **Node.js 20 or newer** with npm
- A free **Supabase** account (hosts PostGIS and pgvector, so no local database or Docker is needed)
- A **Gemini API key** from aistudio.google.com/apikey (only for the document search and AI features)
- A modern browser

Tested on Windows with PowerShell. Commands for macOS and Linux differ only in how the virtual environment is activated.

---

## Setup from scratch

### 1. Clone

```
git clone https://github.com/YOUR-USERNAME/nepal-risk-portal.git
cd nepal-risk-portal
```

### 2. Create the Supabase database

1. Create a project at supabase.com. Choose the **South Asia (Mumbai)** region and a database password that uses only letters and numbers.
2. Open **SQL Editor**, then run:

```sql
create extension if not exists postgis with schema public;
create extension if not exists vector with schema public;
```

3. Verify:

```sql
select postgis_version() as postgis,
       (select extversion from pg_extension where extname = 'vector') as pgvector;
```

4. Click **Connect** and copy the **Session pooler** connection string (host contains `pooler.supabase.com`, port 5432). Use the pooler because the direct connection needs IPv6, which many networks lack.

### 3. Backend

Windows PowerShell:

```
cd backend
python -m venv .venv
.venv\Scripts\Activate.ps1
python -m pip install --upgrade pip
pip install -r requirements.txt
```

macOS or Linux:

```
cd backend
python3 -m venv .venv
source .venv/bin/activate
pip install -r requirements.txt
```

If PowerShell blocks the activation script, run `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned` once.

Create `backend/.env` from `.env.example` and fill in your real values (see [Environment variables](#environment-variables)).

Create the tables, import the real boundaries, then load the sample data:

```
alembic upgrade head
python -m etl.import_boundaries --replace
python -m etl.seed
```

The import downloads about 440 MB the first time (the OpenStreetMap extract of Nepal and the Survey Department boundaries) into `backend/data/raw`, which git ignores. Later runs reuse those files; add `--refresh` to download them again. The import takes 5 to 10 minutes over the Supabase pooler. Expected counts at the end:

```
admin_units [province]: 7
admin_units [district]: 77
admin_units [municipality]: 753
admin_units [ward]: 6709
```

The ward count depends on the OpenStreetMap snapshot (see [Data sources and data quality](#data-sources-and-data-quality)). Both scripts are idempotent: running them again leaves the same counts.

How the import works and how to undo it:

- Every change runs in one transaction, so a failed run changes nothing.
- On its first run it copies the existing `admin_units`, `ward_risk_profiles` and every `unit_code` reference into the schema `boundary_backup`. Later runs leave that backup alone.
- Without `--replace` it only adds the real units. With `--replace` it also re-links incidents and citizen reports to the real unit at their location and deletes the old synthetic units.
- `python -m etl.import_boundaries --restore` rolls back to the backed-up units and links.
- `python -m etl.seed --synthetic-boundaries` loads the old rectangle boundaries from `seed_data/admin_hierarchy.json`, for offline development.

Optional steps:

```
python -m etl.sync_bipad     # pull real BIPAD incidents (falls back to sample data)
python -m etl.seed_docs      # embed sample documents (needs GEMINI_API_KEY)
```

### 4. Frontend

Use a separate terminal:

```
cd frontend
npm install
```

Create `frontend/.env.local`:

```
NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1
```

All frontend packages are pinned to exact versions in `package.json`, so `npm install` gives the same versions that were tested. MapLibre is pinned to v4 on purpose: the newest major versions failed to load their web worker under Next.js. Do not upgrade it without testing the map.

---

## Environment variables

### `backend/.env` (never commit this file)

| Variable | Required | Description |
|---|---|---|
| `DATABASE_URL` | Yes | Supabase Session pooler string, for example `postgresql://postgres.xxxx:PASSWORD@aws-0-ap-south-1.pooler.supabase.com:5432/postgres` |
| `GEMINI_API_KEY` | For AI features | Google AI Studio key |
| `EMBED_MODEL` | No | Default `gemini-embedding-001` |
| `EMBED_DIM` | No | Default `1536`. Must match the `VECTOR(1536)` column. |
| `GEN_MODEL` | No | Model for the ward brief. Default `gemini-3.8-flash`. |
| `GEN_FALLBACK_MODEL` | No | Tried when the main model is overloaded or rate-limited. Empty by default; `gemini-3.5-flash-lite` is a good choice. |
| `CORS_ORIGINS` | No | Allowed frontend origins. Default `["http://localhost:3000"]` |

Rules: no quotes, no spaces around `=`, no square brackets.

### `frontend/.env.local` (never commit this file)

| Variable | Description |
|---|---|
| `NEXT_PUBLIC_API_URL` | Base URL of the API. Variables with the `NEXT_PUBLIC_` prefix are visible to every visitor, so never put secrets there. |

---

## Running the app

Run both servers at the same time, each in its own terminal.

**Terminal 1, backend:**

```
cd backend
.venv\Scripts\Activate.ps1
uvicorn app.main:app --reload --port 8000
```

Interactive API docs: http://localhost:8000/docs

**Terminal 2, frontend:**

```
cd frontend
npm run dev
```

Open http://localhost:3000. You should see the map with the status text "6709 wards loaded" (the nationwide layer is a few megabytes and takes a few seconds). Click **Kathmandu Valley**, click a ward to open the drawer, and drag the risk-weight sliders to recolor the map.

---

## API reference

Base path: `/api/v1`

| Method and path | Description |
|---|---|
| `GET /health` | Server and database status, PostGIS version |
| `GET /admin-units?level=ward&parent_code=...&simplify=...` | GeoJSON FeatureCollection with risk scores and indicator breakdown. `level` is `province`, `district`, `municipality` or `ward`. `simplify` (optional, 0 to 0.01 degrees) simplifies the outlines; the map uses `0.0003`, about 30 m. |
| `GET /admin-units/locate?lat=..&lon=..` | Most specific unit containing a point (404 if none) |
| `GET /admin-units/{unit_code}` | Unit details, risk profile, incident summary and 20 most recent incidents |
| `GET /weather/{unit_code}` | 24, 48 and 72 hour rainfall (mm) and alert level from Open-Meteo, cached 30 minutes. Returns `503` if the service is unreachable. |
| `GET /documents/search?q=..&language=en\|ne&limit=5` | Vector search over `drr_documents` |

Notes:

- Unit codes follow the Survey Department scheme: `NP03` is Bagmati Province, `NP0327` Kathmandu District, `NP0327101` Kathmandu Metropolitan City and `NP0327101-04` its ward 4.
- Responses over 1 KB are gzip-compressed.
- `lat` and `lon` are validated (latitude -90 to 90, longitude -180 to 180). Longitude is the x coordinate in PostGIS.
- Rainfall alert thresholds (50, 100 and 200 mm over 48 h) are illustrative, not official.
- Vector search always returns the closest items even when nothing is relevant, so downstream features must apply a minimum similarity.

---

## Database schema

| Table | Purpose |
|---|---|
| `admin_units` | Provinces, districts, municipalities (palikas) and wards. `geom` is `MULTIPOLYGON` in SRID 4326 with a GiST index. |
| `ward_risk_profiles` | Flood, landslide and earthquake scores, terrain metrics and the JSONB `indicator_breakdown` (six values from 0 to 1) |
| `disaster_incidents` | Historical incidents with casualty and loss figures and a point geometry |
| `citizen_reports` | Crowdsourced hazard reports with AI classification fields (table exists, feature not built) |
| `drr_documents` | Text chunks with `VECTOR(1536)` embeddings for retrieval |

`unit_code` links the tables. Migrations live in `backend/alembic/versions`. The schema `boundary_backup` holds the synthetic units saved by the boundary import (see [Backend](#3-backend)).

---

## Data sources and data quality

| Data | Current state |
|---|---|
| Provinces, districts and palikas | **Real.** Nepal Subnational Administrative Boundaries (COD-AB) from the Survey Department of Nepal and the UN Resident Coordinator's Office, published on [HDX](https://data.humdata.org/dataset/cod-ab-npl). Licence: [CC BY-IGO](https://creativecommons.org/licenses/by/3.0/igo/). 7 provinces, 77 districts and the 753 local levels; the 22 protected areas and lakes in the same layer are skipped. Codes are the Survey Department codes from that dataset. English names only. |
| Wards | **Real, from OpenStreetMap.** No official ward layer is published under an open licence, so wards come from OpenStreetMap (`boundary=administrative`, `admin_level=9`) through the [Geofabrik extract of Nepal](https://download.geofabrik.de/asia/nepal.html). Licence: [ODbL 1.0](https://opendatacommons.org/licenses/odbl/), © OpenStreetMap contributors. Each ward is linked to the palika that contains its interior point. Nepal has 6,743 wards; the December 2026 snapshot gives 6,709, because some ward relations are missing or broken in OpenStreetMap (for example Kathmandu wards 24 and 25). The import lists palikas with gaps. Ward and palika outlines come from different sources, so their edges can differ by a few metres. |
| Nepali names | Provinces: fixed list. Districts, palikas and wards: from OpenStreetMap `name:ne` (or a Devanagari `name`), matched by location. About half the palikas and wards have one; the rest show no Nepali name. |
| Population | **Not available** for the real units: neither source has it, so the drawer shows "unknown". |
| Risk scores and terrain metrics | **Synthetic**, generated deterministically from each ward code. Planned replacement: Urban Atlas Nepal indicators. |
| Incidents | 18 hand-made sample incidents labeled `[SAMPLE]`, plus up to 200 real records pulled from the BIPAD API (`BIPAD-` prefix). BIPAD field names in the mapper come from the API as understood by the author and should be checked against live responses. |
| Rainfall | Live from Open-Meteo. Near zero outside the monsoon season (roughly June to September), which is expected. |
| Guidance documents | Illustrative `[SAMPLE]` paragraphs in English and Nepali with no real shelter locations. Verify emergency numbers (100, 101, 102) locally. |

Licence obligations: credit the Survey Department of Nepal and OpenStreetMap contributors wherever the boundaries are shown. Under the ODbL, a public database derived from the OpenStreetMap wards must also be offered under the ODbL.

---

## Testing and verification

```
cd backend
.venv\Scripts\Activate.ps1
pytest -v
```

There are two groups of tests:

- `tests/test_api.py` runs against your real Supabase database after `etl.import_boundaries --replace` and covers health, the official unit counts, GeoJSON output, parent filtering, outline simplification, input validation (`422`), point lookup including a ward-edge regression test, 404 handling, rainfall classification and the pgvector text format. It does not call Google.
- `tests/test_import_boundaries.py` covers the boundary import helpers with tiny made-up files. It needs no network and no database.
- `tests/test_ward_brief.py` covers the AI ward brief (`POST /api/v1/ai/ward-brief`) and the Gemini client. Gemini, the rainfall API and the database are replaced with fakes, so these tests need no network, no API key and no database. They check grounding of the prompt, citation mapping, the shelter guardrail, bilingual retrieval, data gaps, the retry on invalid model output, error codes (`404`, `422`, `502`, `503`) and the fallback to the second model.

To run only the offline tests:

```
pytest tests/test_ward_brief.py tests/test_import_boundaries.py -v
```

Backend dependencies are pinned to exact versions in `requirements.txt`.

Manual checklist:

1. `GET /api/v1/health` returns `status: ok`.
2. `GET /api/v1/admin-units?level=municipality` returns 753 features.
3. `GET /api/v1/admin-units/NP0327101-11` (Kathmandu ward 11) lists the sample Thapathali flooding incident.
4. The map loads with "6709 wards loaded"; clicking a ward opens the drawer.
5. Moving a risk-weight slider recolors the wards.

Continuous integration and frontend tests are not set up yet.

---

## Troubleshooting

| Symptom | Cause and fix |
|---|---|
| `python --version` shows 3.10 | Install Python 3.12 and tick "Add python.exe to PATH". |
| `password authentication failed` | Wrong database password. Reset it in Supabase, then update `.env`. |
| `could not translate host name` or timeout | You used the direct connection string. Use the Session pooler string. |
| `KeyError: 'DATABASE_URL'` | `.env` is missing or not inside `backend`. |
| `ModuleNotFoundError: No module named 'app'` or `'etl'` | Run commands from the `backend` folder; run scripts as `python -m etl.seed`. |
| `etl.import_boundaries` seems stuck | The first run downloads about 440 MB, then sends about 100 MB of polygons to Supabase. 5 to 10 minutes is normal. |
| `ModuleNotFoundError: No module named 'osmium'` | Run `pip install -r requirements.txt` again; the import needs `osmium` to read the OpenStreetMap extract. |
| Tests expect 753 municipalities but find more | The synthetic units are still loaded. Run `python -m etl.import_boundaries --replace`. |
| Seed incident lands on the municipality, not a ward | Point on a shared ward edge. Fixed by the `ST_DWithin` tolerance and `unit_code` tie-break. |
| `test_api.py` fails with a connection error | Those tests need the Supabase database. Check `DATABASE_URL` in `backend/.env` and that the project is not paused. |
| `pytest` reports `collected 0 items` | Test files must be named `test_*.py` inside `backend/tests` and functions must start with `test_`. |
| Next.js: "Export default doesn't exist in target module" for `maplibre-gl` | The newest MapLibre dropped the default export. Pin v4 with `npm install maplibre-gl@4`. |
| Browser: "Worker failed to load" | Same cause. Pin `maplibre-gl@4`, delete `.next`, restart `npm run dev`. |
| Map popup text looks faded | Add explicit popup styles in `globals.css`. |
| "Could not load wards: Failed to fetch" | Backend not running or CORS origin mismatch. Check `http://localhost:8000/api/v1/health`. |
| Embedding errors: 400 or 403 | Invalid API key. 404: model name changed, update `EMBED_MODEL`. 429: rate limit, wait and retry. |
| `npm audit` reports vulnerabilities | Review with `npm audit`. Do not run `npm audit fix --force` blindly; it can break the build. |

---

## Security notes

- `.env` and `.env.local` are in `.gitignore`. Always run `git status` before committing and confirm neither appears.
- If a secret is ever committed, treat it as leaked: rotate the database password or API key immediately. Deleting the file in a later commit does not remove it from Git history.
- SQL uses bound parameters everywhere. Never build SQL by concatenating user input.
- The Supabase dashboard may show "RLS disabled" warnings. The backend connects directly with the database password rather than through Supabase's public API, so this is acceptable for development. Review it (and consider enabling Row Level Security) before deploying.
- Free-tier AI APIs may use submitted text to improve their products. Do not send private citizen data through them. Review this before the citizen reporting feature goes live.
- The OpenStreetMap tile server is for light development use only. Switch to a proper tile provider before public deployment.
- Admin routes (planned) must be protected by authentication before any real use.

---

## Roadmap

Completed: `POST /api/v1/ai/ward-brief` (structured JSON with risk summary, prioritized actions, safe-zone guidance, citations, and an explicit "no records" statement instead of invented shelters) and the bilingual (English, Nepali) brief in the drawer.

1. Verify document search (embeddings, `seed_docs`, similarity thresholds)
2. Province to district to municipality to ward drill-down and the Terai and Hill-zone presets
3. Citizen hazard reporting: map pin, `ST_Contains` ward resolution, 250 m and 3 hour deduplication, photo upload, multimodal AI triage
4. Protected admin triage dashboard (`/admin/triage`)
5. PWA service worker for offline ward profiles, checklists and helpline numbers
6. Real data: ward population (CBS census 2021), Urban Atlas Nepal indicators, real DRR documents with PDF chunking
7. Docker Compose, CI, and deployment (frontend and backend hosting, production tile provider, HTTPS)

---

## Acknowledgements

Survey Department of Nepal and the UN Resident Coordinator's Office in Nepal (administrative boundaries, CC BY-IGO, via HDX), OpenStreetMap contributors (ward boundaries and Nepali names, ODbL; map tiles), Geofabrik, MapLibre, Open-Meteo, BIPAD Portal (Government of Nepal), Supabase, and the PostGIS, pgvector and pyosmium projects.