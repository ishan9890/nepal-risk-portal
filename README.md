# Nepal Risk Portal

**Ward-level flood, landslide and earthquake risk intelligence for Nepal.**

Nepal Risk Portal is an interactive web map that shows disaster risk for every ward in Nepal. It brings administrative boundaries, historical disaster records, live rainfall forecasts and an AI-generated preparedness brief together in one place, in English and Nepali.

![Map of Nepal divided into its seven provinces, ready to drill down](docs/images/map-nepal.jpg)

> [!WARNING]
> **This is a work in progress and not an official risk assessment.** The boundaries and census population are real, and the hazard scores come from **published hazard models**, which are too coarse for decisions about a single place. The guidance documents are still **samples**. Do not use this portal for real emergency decisions.

---

## Why this project exists

Nepal is one of the most disaster-exposed countries in the world. Monsoon floods, landslides and earthquakes affect communities every year, yet risk information is usually published at district or municipality level, spread across many sources, and rarely written for the people who live in a specific ward.

The ward is the smallest unit of local government in Nepal and the level where preparedness actually happens. This project aims to give residents, ward officials and responders a single, ward-level view that answers three questions:

1. **How exposed is this ward?** Flood, landslide and earthquake scores that rank it against every other ward, built from published hazard models.
2. **What is happening now?** Rainfall forecasts for the next 24, 48 and 72 hours.
3. **What should we do?** A short, grounded preparedness brief in plain English or Nepali.

---

## Key features

- **Province to ward drill-down.** Go through all 7 provinces, 77 districts and 753 local levels (palikas) down to 6,709 wards, on the map or in the list beside it. Step back up with the path above the place name, or sideways by clicking a neighbouring area. Each step loads only the area you open. Wards are drawn as a colour-coded choropleth; larger areas stay neutral because they have no score.
- **Find my ward, and links to any place.** Your location opens your own ward directly. Every area and ward has its own address, so it can be bookmarked and shared, and the back button works.
- **Choose what the colours show.** Colour the wards by one hazard, or by all three in a mix you set with sliders. The open wards recolour instantly because the score is computed in the browser.
- **Ward pages.** Open any ward to see where it stands against the rest of Nepal and the other wards of its palika, the modelled values behind each score, census population, past disasters and a rainfall forecast with an alert level.
- **AI preparedness brief.** A bilingual (English and Nepali) brief for residents or officials, grounded in the ward's own data and retrieved guidance documents, with citations. When there are no shelter records it says so instead of inventing locations.
- **Citizen hazard reports.** Anyone can pin a hazard on the map, without an account. An admin reviews each report and writes the text the public sees; approved reports show for 30 days, with the place rounded to about 100 m.
- **Spatial API.** A FastAPI service with GeoJSON output, point-in-ward lookup, outline simplification and interactive OpenAPI docs.
- **Real administrative boundaries.** Official Survey Department boundaries for provinces, districts and palikas, and OpenStreetMap ward boundaries, imported by a reproducible and reversible ETL script.
- **Graceful degradation.** Weather results are cached and fail softly, and the incident sync falls back to bundled sample data when the upstream service is unavailable.

---

## Screenshots

| Kathmandu Metropolitan City at ward level | Ward with an AI preparedness brief |
|---|---|
| ![Kathmandu wards coloured by modelled hazard, with the breadcrumb and the flood, landslide and earthquake sliders](docs/images/map-kathmandu.jpg) | ![Ward drawer showing census population, hazard score, rainfall forecast and a generated preparedness brief](docs/images/ward-brief.jpg) |

---

## Architecture

```
 Browser (Next.js)
   |  MapLibre map, place list, ward pages
   |  HTTP (JSON / GeoJSON)
   v
 FastAPI service  ------>  Open-Meteo, MET Norway (rainfall forecast)
   |              ------>  Google Gemini (embeddings, ward brief)
   |  async SQL
   v
 PostgreSQL on Supabase
   - PostGIS: boundaries, spatial lookups, GeoJSON output
   - pgvector: embeddings for document retrieval

 ETL scripts (backend/etl): boundary import, census and hazard import, seeding, BIPAD incident sync, document embedding
```

Design principles:

- **The browser never talks to the database.** All data goes through the API, which holds the credentials.
- **Scores are recomputed client-side.** Each ward stores three hazard scores from 0 to 100, so changing the weights needs no round trip.
- **Spatial lookups tolerate shared edges.** A point on the border between two wards still resolves to a ward.
- **External services are optional.** The map works without the weather or AI services; those panels show "unavailable" instead of failing.

### Tech stack

| Layer | Technology |
|---|---|
| Frontend | Next.js 15 (App Router), TypeScript, Tailwind CSS, MapLibre GL JS 4 |
| Backend | Python 3.12, FastAPI, SQLAlchemy 2 (async), GeoAlchemy2, Pydantic 2 |
| Database | PostgreSQL with PostGIS and pgvector (Supabase), Alembic migrations |
| AI | Google Gemini for embeddings and the grounded ward brief |
| External data | Open-Meteo and MET Norway forecasts, BIPAD Portal incidents |
| Testing | pytest, httpx |

### Repository layout

```
nepal-risk-portal/
├── backend/
│   ├── app/            # FastAPI app: routers, services, models, config
│   ├── alembic/        # database migrations
│   ├── etl/            # boundary, census and hazard imports, seeding, BIPAD sync, document embedding
│   ├── seed_data/      # sample incidents and guidance documents
│   └── tests/          # pytest suite
├── frontend/
│   └── src/            # Next.js app, map and panel components, API client
├── docs/               # setup and deployment guides, API reference, data sources, screenshots
└── render.yaml         # hosting configuration for the API
```

---

## Data sources and licences

| Data | Source | Licence | Status |
|---|---|---|---|
| Provinces, districts, palikas | Survey Department of Nepal and UN RCO Nepal, [COD-AB on HDX](https://data.humdata.org/dataset/cod-ab-npl) | [CC BY-IGO 3.0](https://creativecommons.org/licenses/by/3.0/igo/) | Real |
| Wards and Nepali names | [OpenStreetMap](https://www.openstreetmap.org/) via [Geofabrik](https://download.geofabrik.de/asia/nepal.html) | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/), © OpenStreetMap contributors | Real (6,709 of 6,743 wards) |
| Rainfall forecast | [Open-Meteo](https://open-meteo.com/), or based on data from [MET Norway](https://api.met.no/) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Live |
| Historical incidents | [BIPAD Portal](https://bipadportal.gov.np/), plus labelled sample records | Government of Nepal | Partly real |
| Population | [2021 census, Table 35](https://censusresults.nsonepal.gov.np/), National Statistics Office of Nepal | No open licence stated; all rights reserved by the source | Real |
| Flood score | [METEOR / Fathom](https://zenodo.org/records/19053959) river flood map, 90 m | [ODbL 1.0](https://opendatacommons.org/licenses/odbl/) | Modelled |
| Landslide score | [Kincey et al. 2023](https://zenodo.org/records/8307964) rainfall-triggered susceptibility, 30 m | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) | Modelled |
| Earthquake score | [METEOR / GEM](https://zenodo.org/records/19002227) ground shaking, about 2.8 km | [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), non-commercial only | Modelled |
| Guidance documents | Illustrative sample paragraphs | n/a | **Synthetic** |

A few wards are missing because their boundaries are absent or broken in OpenStreetMap. Rainfall alert thresholds are illustrative, not official. Full details, known gaps and licence obligations are in [docs/data-sources.md](docs/data-sources.md).

---

## Quick start

**Prerequisites:** Python 3.12+, Node.js 20+, a free [Supabase](https://supabase.com/) project with the `postgis` and `vector` extensions enabled, and optionally a [Gemini API key](https://aistudio.google.com/apikey) for the AI features.

```bash
git clone https://github.com/ishan9890/nepal-risk-portal.git
cd nepal-risk-portal
```

**Backend**

```bash
cd backend
python -m venv .venv
source .venv/bin/activate          # Windows: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
cp .env.example .env               # then set DATABASE_URL and GEMINI_API_KEY

alembic upgrade head               # create the tables
python -m etl.import_boundaries --replace   # real boundaries (about 440 MB download, 5 to 10 minutes)
python -m etl.seed                 # sample incidents
pip install -r requirements-etl.txt
python -m etl.import_risk          # census population and hazard scores (about 735 MB download)

uvicorn app.main:app --reload --port 8000
```

**Frontend** (in a second terminal)

```bash
cd frontend
npm install
echo "NEXT_PUBLIC_API_URL=http://localhost:8000/api/v1" > .env.local
npm run dev
```

Open http://localhost:3000. The map should report "7 provinces"; click one to drill down. The API docs are at http://localhost:8000/docs.

The full walkthrough, including Supabase setup, every environment variable, optional data syncs, rollback of the boundary import and troubleshooting, is in **[docs/setup.md](docs/setup.md)**. Endpoints and tables are described in [docs/api.md](docs/api.md).

---

## Tests

```bash
cd backend
pytest -v
```

- `tests/test_api.py` checks the API against a database loaded with the real boundaries.
- `tests/test_reports.py` writes to a throwaway database and is skipped without `TEST_DATABASE_URL` (see [docs/setup.md](docs/setup.md#testing-and-verification)).
- The other test files run fully offline, with the database, Gemini and the weather service replaced by fakes:

```bash
pytest --ignore tests/test_api.py -v
```

Frontend tests and continuous integration are not set up yet.

---

## Project status and roadmap

| Area | Status |
|---|---|
| Spatial database, migrations and seed scripts | Done |
| Real administrative boundaries down to ward level | Done |
| Spatial API, rainfall endpoint, BIPAD incident sync | Done |
| Ward map, ward pages and adjustable hazard mix | Done |
| Bilingual AI preparedness brief | Done |
| Document search over guidance documents | Being verified |
| Province to ward drill-down | Done |
| Citizen hazard reporting, reviewed before publication | Done, without photos |
| Admin review dashboard with sign-in and optional AI triage | Done |
| Offline mode (PWA) | Planned |
| Census population and modelled flood, landslide and earthquake scores | Done |
| Hosting setup for Render and Vercel | Done, see [docs/deployment.md](docs/deployment.md) |
| Docker Compose and CI | Planned |

Next steps, roughly in order:

1. Verify document search and similarity thresholds.
2. Add photos to citizen reports.
3. Cache ward profiles, checklists and helpline numbers for offline use.
4. Replace the sample guidance with real disaster risk reduction documents.
5. Containerise, add CI and move to a production tile provider.

---

## Contributing

This is currently a personal project, but issues and suggestions are welcome. If you spot a data problem (a missing or misplaced ward, a wrong Nepali name, an incorrect incident), please [open an issue](https://github.com/ishan9890/nepal-risk-portal/issues) with the ward code and what you expected.

For code changes, open an issue first to discuss the idea, then send a pull request from a feature branch with [Conventional Commit](https://www.conventionalcommits.org/) messages and passing tests. Never commit `.env` files or credentials; see [docs/security.md](docs/security.md).

---

## Licence

No licence has been chosen for the source code yet, so all rights are reserved by the author until a `LICENSE` file is added.

Third-party data keeps its own licence. If you reuse the boundaries, credit the Survey Department of Nepal (CC BY-IGO) and © OpenStreetMap contributors (ODbL). A public database derived from the OpenStreetMap wards or the METEOR flood map must also be offered under the ODbL. The earthquake data may not be used commercially, so a commercial version of the portal needs another source.

---

## Acknowledgements

Survey Department of Nepal and the UN Resident Coordinator's Office in Nepal, OpenStreetMap contributors, Geofabrik, BIPAD Portal (Government of Nepal), Open-Meteo, MET Norway, the National Statistics Office of Nepal, the METEOR project (British Geological Survey, Fathom, GEM Foundation), Kincey et al. at Durham University, MapLibre, Supabase, and the PostGIS, pgvector and pyosmium projects.
