# API and database reference

## API reference

Base path: `/api/v1`

| Method and path | Description |
|---|---|
| `GET /health` | Server and database status, PostGIS version |
| `GET /admin-units?level=ward&parent_code=...&simplify=...` | GeoJSON FeatureCollection with hazard scores and the modelled values behind them. `level` is `province`, `district`, `municipality` or `ward`. `simplify` (optional, 0 to 0.01 degrees) simplifies the outlines. The map loads one area at a time with `parent_code`, from `0.002` (about 200 m) for provinces to `0.0001` (about 10 m) for wards. Without `parent_code`, `simplify` must be at least `0.001`; otherwise the answer is `422`. |
| `GET /admin-units/locate?lat=..&lon=..` | Most specific unit containing a point (404 if none) |
| `GET /admin-units/{unit_code}` | Unit details, a point inside the unit, risk profile, incident summary and 20 most recent incidents |
| `GET /weather/{unit_code}` | 24, 48 and 72 hour rainfall (mm) and alert level, cached at least 30 minutes. `source` is Open-Meteo, or MET Norway when Open-Meteo fails. Returns `503` if both are unreachable. The website asks Open-Meteo directly instead, because its free limits are counted per address and a hosted API shares its address with other apps. |
| `GET /documents/search?q=..&language=en\|ne&limit=5` | Vector search over `drr_documents` |
| `GET /reports` | Approved citizen reports from the last 30 days, as GeoJSON. Holds the text written by the admin and the place rounded to about 100 m, never the original report. |
| `POST /reports` | Send a report: `hazard_type`, `description` (10 to 1000 characters), `lat`, `lon`. Stored as `pending`. `422` outside Nepal, `429` over a limit. |
| `POST /admin/login` | Exchange the admin `password` for a token that lasts 8 hours. `503` until `ADMIN_PASSWORD_HASH` is set. |
| `GET /admin/reports?status=..&limit=..&offset=..` | Full reports with one status, and the number per status |
| `PATCH /admin/reports/{id}` | Set `status` (`pending`, `verified`, `resolved`, `rejected`), `hazard_type` and `public_summary`. Publishing needs a `public_summary`. |
| `DELETE /admin/reports/{id}` | Permanently delete a rejected report |
| `POST /admin/reports/{id}/triage` | Gemini suggests a category and severity. `404` unless `REPORT_AI_TRIAGE` is on. |

Notes:

- Every `/admin` endpoint except the sign-in needs the header `Authorization: Bearer TOKEN` and answers `401` without it.

- Unit codes follow the Survey Department scheme: `NP03` is Bagmati Province, `NP0327` Kathmandu District, `NP0327101` Kathmandu Metropolitan City and `NP0327101-04` its ward 4.
- The endpoints that call Gemini, `/documents/search`, `/ai/ward-brief` and the report triage, return `429` once the configured limit is reached.
- Responses over 1 KB are gzip-compressed.
- `lat` and `lon` are validated (latitude -90 to 90, longitude -180 to 180). Longitude is the x coordinate in PostGIS.
- Rainfall alert thresholds (50, 100 and 200 mm over 48 h) are illustrative, not official.
- Vector search always returns the closest items even when nothing is relevant, so downstream features must apply a minimum similarity.

---

## Database schema

| Table | Purpose |
|---|---|
| `admin_units` | Provinces, districts, municipalities (palikas) and wards. `geom` is `MULTIPOLYGON` in SRID 4326 with a GiST index. |
| `ward_risk_profiles` | Flood, landslide and earthquake scores (0 to 100) and the JSONB `indicator_breakdown` with the import method and the modelled values. The API skips profiles that name no method. The terrain columns are empty for now. |
| `disaster_incidents` | Historical incidents with casualty and loss figures and a point geometry |
| `citizen_reports` | Hazard reports from visitors: the original `description` (private), the `public_summary`, the review status and the AI suggestion. Reports of the same hazard within 500 m and 24 hours share a `cluster_id`. |
| `ai_usage` | Requests to the Gemini endpoints per UTC day, for the site-wide limit |
| `drr_documents` | Text chunks with `VECTOR(1536)` embeddings for retrieval |

`unit_code` links the tables. Migrations live in `backend/alembic/versions`. The schema `boundary_backup` holds the synthetic units saved by the boundary import, and `risk_backup` the population and risk profiles from before the first hazard import (see [Backend](setup.md#3-backend)).

