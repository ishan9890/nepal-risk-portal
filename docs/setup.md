# Setup guide

Step-by-step instructions for running the Nepal Risk Portal locally. For a short overview, see the [README](../README.md).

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
git clone https://github.com/ishan9890/nepal-risk-portal.git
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

Create the tables, import the real boundaries, load the sample incidents, then import the census population and hazard scores:

```
alembic upgrade head
python -m etl.import_boundaries --replace
python -m etl.seed
pip install -r requirements-etl.txt
python -m etl.import_risk
```

The import downloads about 440 MB the first time (the OpenStreetMap extract of Nepal and the Survey Department boundaries) into `backend/data/raw`, which git ignores. Later runs reuse those files; add `--refresh` to download them again. The import takes 5 to 10 minutes over the Supabase pooler. Expected counts at the end:

```
admin_units [province]: 7
admin_units [district]: 77
admin_units [municipality]: 753
admin_units [ward]: 6709
```

The ward count depends on the OpenStreetMap snapshot (see [Data sources and data quality](data-sources.md)). The scripts are idempotent: running them again leaves the same counts.

How the boundary import works and how to undo it:

- Every change runs in one transaction, so a failed run changes nothing.
- On its first run it copies the existing `admin_units`, `ward_risk_profiles` and every `unit_code` reference into the schema `boundary_backup`. Later runs leave that backup alone.
- Without `--replace` it only adds the real units. With `--replace` it also re-links incidents and citizen reports to the real unit at their location and deletes the old synthetic units.
- `python -m etl.import_boundaries --restore` rolls back to the backed-up units and links.
- `python -m etl.seed --synthetic-boundaries` loads the old rectangle boundaries from `seed_data/admin_hierarchy.json`, for offline development.

The census and hazard import (`etl.import_risk`) downloads about 735 MB and unpacks a 1.9 GB landslide raster into the same folder. `requirements-etl.txt` holds the packages only this script needs.

- `python -m etl.import_risk --dry-run` only reads the database and writes the results to `backend/data/ward_risk_preview.csv`.
- On its first real run it copies the current population and risk profiles into the schema `risk_backup`, and changes everything in one transaction.
- `python -m etl.import_risk --restore` puts the saved values back.
- [How the hazard scores work](data-sources.md#how-the-hazard-scores-work) explains the method and its limits.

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
| `CORS_ORIGINS` | No | Allowed frontend origins, separated by commas. Default `http://localhost:3000` |
| `AI_DAILY_LIMIT` | No | Requests per UTC day to the endpoints that call Gemini, for all visitors together. Default `0`, no limit. |
| `AI_HOURLY_LIMIT_PER_CLIENT` | No | The same per hour and visitor. Default `0`, no limit. |
| `MET_NORWAY_USER_AGENT` | No | Turns on MET Norway as the second rainfall source. Its [terms](https://api.met.no/doc/TermsOfService) require a website or contact address here. Empty by default, which turns it off. |
| `ADMIN_PASSWORD_HASH` | For the admin page | Made by `python -m app.hash_password`. Empty by default, which turns the sign-in off. |
| `REPORT_HOURLY_LIMIT_PER_CLIENT` | No | Citizen reports per hour and visitor. Default `5`; `0` means no limit. |
| `REPORT_DAILY_LIMIT` | No | Citizen reports from everyone in 24 hours. Default `200`; `0` means no limit. |
| `REPORT_AI_TRIAGE` | No | `true` shows the "Suggest with AI" button to the admin. Read the [security notes](security.md) first. Default `false`. |
| `CLIENT_IP_HEADER` | No | Header in which the hosting proxy passes the visitor's address. Empty by default. |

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

Open http://localhost:3000. You should see Nepal with a list of "7 provinces". Click Bagmati, Kathmandu and then Kathmandu Metropolitan City to reach its wards. Click a ward to open its page, and use "Change the mix" on the map to recolor the wards. The breadcrumb takes you back up.

## Testing and verification

```
cd backend
.venv\Scripts\Activate.ps1
pytest -v
```

The tests fall into three groups: against your database, offline, and against a throwaway database:

- `tests/test_api.py` runs against your real Supabase database after `etl.import_boundaries --replace` and covers health, the official unit counts, GeoJSON output, parent filtering, outline simplification, input validation (`422`), point lookup including a ward-edge regression test, 404 handling, rainfall classification and the pgvector text format. It does not call Google.
- `tests/test_import_boundaries.py` and `tests/test_import_risk.py` cover the import helpers with tiny made-up data. They need no network and no database; two raster tests are skipped without `requirements-etl.txt`.
- `tests/test_weather.py` covers the rainfall forecast and its second source. It needs no network and no database.
- `tests/test_ai_limits.py` covers the limits on Gemini usage and the CORS setting. It needs no network and no database.
- `tests/test_ward_brief.py` covers the AI ward brief (`POST /api/v1/ai/ward-brief`) and the Gemini client. Gemini, the rainfall API and the database are replaced with fakes, so these tests need no network, no API key and no database. They check grounding of the prompt, citation mapping, the shelter guardrail, bilingual retrieval, data gaps, the retry on invalid model output, error codes (`404`, `422`, `502`, `503`) and the fallback to the second model.

- `tests/test_admin_auth.py` covers the admin sign-in and checks that every admin route refuses requests without a token. It needs no network and no database.
- `tests/test_reports.py` covers citizen reports and their review. It **deletes and writes rows**, so it is skipped unless `TEST_DATABASE_URL` names a separate PostgreSQL database with the `postgis` and `vector` extensions. Run `alembic upgrade head` once with `DATABASE_URL` set to that database, then run the tests with `TEST_DATABASE_URL` set to it. Never use the real database here.

To run only the offline tests:

```
pytest --ignore tests/test_api.py -v
```

Backend dependencies are pinned to exact versions in `requirements.txt`.

Manual checklist:

1. `GET /api/v1/health` returns `status: ok`.
2. `GET /api/v1/admin-units?level=municipality&simplify=0.001` returns 753 features.
3. `GET /api/v1/admin-units/NP0327101-11` (Kathmandu ward 11) lists the sample Thapathali flooding incident.
4. The map loads with "7 provinces". Clicking a province, district and palika drills down to its wards, the path above the place name steps back up, and clicking a ward opens its page.
5. Choosing a hazard in the map key, or changing the mix, recolors the wards.
6. "Report a hazard" places a pin and sends a report. It appears at http://localhost:3000/admin, and on the map only after it is published there.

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
| "Could not load provinces: Failed to fetch" | Backend not running or CORS origin mismatch. Check `http://localhost:8000/api/v1/health`. |
| Embedding errors: 400 or 403 | Invalid API key. 404: model name changed, update `EMBED_MODEL`. 429: rate limit, wait and retry. |
| `npm audit` reports vulnerabilities | Review with `npm audit`. Do not run `npm audit fix --force` blindly; it can break the build. |

