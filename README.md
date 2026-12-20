# Nepal Ward-Level Disaster, Flood & Urban Risk Intelligence Portal

An interactive web portal that maps flood, landslide and earthquake risk down to the ward level across Nepal. It combines spatial boundaries, historical disaster records, live rainfall forecasts and a bilingual AI preparedness brief for each ward.

> **Status: work in progress.** The map, spatial API, weather, drawer, risk sliders and incident sync work. The AI copilot, citizen reporting, admin triage and offline mode are not built yet. See [Project status](#project-status).

> **Data warning:** the boundaries, risk scores and most documents in this repository are **synthetic placeholders** for development. Wards are simple rectangles, not real boundaries. Nothing here is an official risk assessment. Do not use it for real emergency decisions.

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
| Idempotent seed script (sample hierarchy, risk profiles, incidents) | Done |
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
| Real boundary data (Open Knowledge Nepal) | Not started |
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
   seed.py, sync_bipad.py, seed_docs.py  --->  same database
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
│   ├── etl/
│   │   ├── seed.py              # hierarchy, risk profiles, incidents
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

Create the tables and load the sample data:

```
alembic upgrade head
python -m etl.seed
```

Expected seed output:

```
admin_units [province]: 7
admin_units [district]: 6
admin_units [municipality]: 3
admin_units [ward]: 71
ward_risk_profiles: 71
disaster_incidents: 18
Incidents that matched no area: 0
```

The seed is idempotent: running it again leaves the same counts.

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

Open http://localhost:3000. You should see the map with the status text "71 wards loaded". Click **Kathmandu Valley**, click a ward to open the drawer, and drag the risk-weight sliders to recolor the map.

---

## API reference

Base path: `/api/v1`

| Method and path | Description |
|---|---|
| `GET /health` | Server and database status, PostGIS version |
| `GET /admin-units?level=ward&parent_code=...` | GeoJSON FeatureCollection with risk scores and indicator breakdown. `level` is `province`, `district`, `municipality` or `ward`. |
| `GET /admin-units/locate?lat=..&lon=..` | Most specific unit containing a point (404 if none) |
| `GET /admin-units/{unit_code}` | Unit details, risk profile, incident summary and 20 most recent incidents |
| `GET /weather/{unit_code}` | 24, 48 and 72 hour rainfall (mm) and alert level from Open-Meteo, cached 30 minutes. Returns `503` if the service is unreachable. |
| `GET /documents/search?q=..&language=en\|ne&limit=5` | Vector search over `drr_documents` |

Notes:

- `lat` and `lon` are validated (latitude -90 to 90, longitude -180 to 180). Longitude is the x coordinate in PostGIS.
- Rainfall alert thresholds (50, 100 and 200 mm over 48 h) are illustrative, not official.
- Vector search always returns the closest items even when nothing is relevant, so downstream features must apply a minimum similarity.

---

## Database schema

| Table | Purpose |
|---|---|
| `admin_units` | Provinces, districts, municipalities and wards. `geom` is `MULTIPOLYGON` in SRID 4326 with a GiST index. |
| `ward_risk_profiles` | Flood, landslide and earthquake scores, terrain metrics and the JSONB `indicator_breakdown` (six values from 0 to 1) |
| `disaster_incidents` | Historical incidents with casualty and loss figures and a point geometry |
| `citizen_reports` | Crowdsourced hazard reports with AI classification fields (table exists, feature not built) |
| `drr_documents` | Text chunks with `VECTOR(1536)` embeddings for retrieval |

`unit_code` links the tables. Migrations live in `backend/alembic/versions`.

---

## Data sources and data quality

| Data | Current state |
|---|---|
| Boundaries | **Synthetic.** Seven province boxes, six district boxes, three municipality boxes and 71 grid-cell wards for Kathmandu, Lalitpur and Bhaktapur. Planned replacement: Open Knowledge Nepal `LocalBoundaries`. |
| Population | Rounded approximations. Ward population is the municipality total divided evenly. |
| Risk scores and terrain metrics | **Synthetic**, generated deterministically from each ward code. Planned replacement: Urban Atlas Nepal indicators. |
| Incidents | 18 hand-made sample incidents labeled `[SAMPLE]`, plus up to 200 real records pulled from the BIPAD API (`BIPAD-` prefix). BIPAD field names in the mapper come from the API as understood by the author and should be checked against live responses. |
| Rainfall | Live from Open-Meteo. Near zero outside the monsoon season (roughly June to September), which is expected. |
| Guidance documents | Illustrative `[SAMPLE]` paragraphs in English and Nepali with no real shelter locations. Verify emergency numbers (100, 101, 102) locally. |

Until real boundaries are loaded, most BIPAD incidents attach to a province, a district or nothing, because the placeholder shapes cover only a small part of the country.

---

## Testing and verification

```
cd backend
.venv\Scripts\Activate.ps1
pytest -v
```

There are two groups of tests:

- `tests/test_api.py` runs against your real Supabase database and covers health, GeoJSON output, parent filtering, input validation (`422`), point lookup including a ward-edge regression test, 404 handling, rainfall classification and the pgvector text format. It does not call Google.
- `tests/test_ward_brief.py` covers the AI ward brief (`POST /api/v1/ai/ward-brief`) and the Gemini client. Gemini, the rainfall API and the database are replaced with fakes, so these tests need no network, no API key and no database. They check grounding of the prompt, citation mapping, the shelter guardrail, bilingual retrieval, data gaps, the retry on invalid model output, error codes (`404`, `422`, `502`, `503`) and the fallback to the second model.

To run only the offline tests:

```
pytest tests/test_ward_brief.py -v
```

Backend dependencies are pinned to exact versions in `requirements.txt`.

Manual checklist:

1. `GET /api/v1/health` returns `status: ok`.
2. `GET /api/v1/admin-units?level=ward` returns 71 features.
3. `GET /api/v1/admin-units/NP-M-KATHMANDU-MC-W04` shows one incident (Thapathali flooding).
4. The map loads with "71 wards loaded"; clicking a ward opens the drawer.
5. Setting River proximity to 100% and all other sliders to 0 gives Ward 4 a score of about 89.4; Reset returns it to about 58.1.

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
6. Real data: Open Knowledge Nepal boundaries, Urban Atlas Nepal indicators, real DRR documents with PDF chunking
7. Docker Compose, CI, and deployment (frontend and backend hosting, production tile provider, HTTPS)

---

## Acknowledgements

OpenStreetMap contributors, MapLibre, Open-Meteo, BIPAD Portal (Government of Nepal), Open Knowledge Nepal, Supabase, and the PostGIS and pgvector projects.