"""
Load census population and modelled hazard scores for the real wards.

Sources (details and licences in docs/data-sources.md):

* Population: National Population and Housing Census 2021, Table 35 (ward level
  population), National Statistics Office of Nepal.
* Flood: METEOR / Fathom river flood depth, 1-in-100-year event, 90 m grid (ODbL).
* Landslide: Kincey et al. rainfall-triggered landslide susceptibility, 30 m
  grid (CC BY 4.0).
* Earthquake: METEOR / GEM peak ground acceleration with a 10% chance of being
  exceeded in 50 years, grid of about 2.8 km (CC BY-NC-SA 4.0).

Each hazard has one measured value per ward:

* flood: share of the ward's land under at least 10 cm of water, in percent
* landslide: mean susceptibility, from 0 to 1, with land the map leaves out as 0
* earthquake: mean peak ground acceleration, in g

The score of a hazard is the percentage of wards with a lower value, so it
ranks wards against each other. It is not a probability or an official rating.

Run from the backend folder, after python -m etl.import_boundaries:

    pip install -r requirements-etl.txt
    python -m etl.import_risk --dry-run    # calculate and write a CSV; the database is only read
    python -m etl.import_risk              # calculate and load
    python -m etl.import_risk --restore    # put the previous values back

Every database change happens in one transaction. Before the first change the
current population and risk profiles are copied to the schema "risk_backup",
once, so --restore can always bring them back.

Downloads (about 735 MB) are cached in backend/data/raw, which git ignores.
"""
import argparse
import csv
import difflib
import json
import re
import shutil
import sys
import zipfile
from collections import defaultdict
from pathlib import Path

from sqlalchemy import text

from etl.import_boundaries import RAW_DIR, download
from etl.seed import UPSERT_RISK, get_engine

BACKUP_SCHEMA = "risk_backup"
PREVIEW_CSV = RAW_DIR.parent / "ward_risk_preview.csv"

# Marks a profile built from the sources above. The website and the AI brief
# ignore profiles without it, so old demo values are never shown as real.
METHOD = "modelled-2026-12"

ZENODO = "https://zenodo.org/api/records/{}/files/{}/content"
CENSUS_URL = "https://censusresults.nsonepal.gov.np/files/ward/P{}/Ward%20level%20density.xlsx"
FLOOD_URL = ZENODO.format(19053959, "FU_1in100.tif")
LANDSLIDE_URL = ZENODO.format(8307964, "LandslideSusceptibility30m.zip")
EARTHQUAKE_URL = ZENODO.format(19002227, "METEOR_SeismicHazard_Nepal.zip")

MIN_FLOOD_DEPTH_M = 0.1
PERMANENT_WATER = 900  # the flood map marks rivers and lakes as 999


# ---------------------------------------------------------------------------
# 1. Census population
# ---------------------------------------------------------------------------
PALIKA_TYPE = re.compile(
    r"\s*(sub[- ]*metropoli\w* city|metropoli\w* city|rural municipality|municipality|gaunpalika)\s*$",
    re.IGNORECASE,
)


def name_key(name: str) -> str:
    """'Solu DhudhakundaMunicipality' and 'Solu Dhudhakunda Municipality' -> same key."""
    return re.sub("[^a-z]", "", PALIKA_TYPE.sub("", name).lower())


def read_census(paths: list[Path]) -> dict[tuple[str, str], dict[int, int]]:
    """{(district key, palika key): {ward number: population in 2021}}

    Grouped by name, because the palika codes in the file are not unique."""
    import openpyxl

    palikas: dict[tuple[str, str], dict[int, int]] = defaultdict(dict)
    for path in paths:
        sheet = openpyxl.load_workbook(path, read_only=True).active
        for row in sheet.iter_rows(values_only=True):
            if not str(row[0] or "").strip().isdigit():
                continue  # title and header rows
            wards = palikas[(name_key(row[4]), name_key(row[5]))]
            ward = int(row[6])
            if ward in wards:
                raise ValueError(f"{path.name}: {row[5]} ward {ward} appears twice")
            wards[ward] = int(row[8])
    return dict(palikas)


def match_palikas(census: dict, units: list[dict]) -> dict[str, dict[int, int]]:
    """{palika unit_code: {ward number: population}}

    Exact names first, then the closest spelling left in the same district."""
    district_names = {u["unit_code"]: name_key(u["name_en"])
                      for u in units if u["admin_level"] == "district"}
    by_district: dict[str, dict[str, str]] = defaultdict(dict)
    for u in units:
        if u["admin_level"] == "municipality":
            by_district[district_names[u["parent_code"]]][name_key(u["name_en"])] = u["unit_code"]

    matched: dict[str, dict[int, int]] = {}
    for district in {d for d, _ in census}:
        ours = dict(by_district.get(district, {}))
        theirs = {p: wards for (d, p), wards in census.items() if d == district}
        for name in [n for n in theirs if n in ours]:
            matched[ours.pop(name)] = theirs.pop(name)
        pairs = sorted(
            ((difflib.SequenceMatcher(None, a, b).ratio(), a, b) for a in theirs for b in ours),
            reverse=True,
        )
        for ratio, a, b in pairs:
            if ratio >= 0.6 and a in theirs and b in ours:
                print(f"  Census name '{a}' matched to '{b}' in {district}")
                matched[ours.pop(b)] = theirs.pop(a)
        for name in theirs:
            print(f"  No match for census palika '{name}' in {district}")
    return matched


def population_by_unit(matched: dict[str, dict[int, int]]) -> dict[str, int]:
    """Population of every ward, and the totals of the areas above."""
    out: dict[str, int] = defaultdict(int)
    for palika, wards in matched.items():
        for ward, people in wards.items():
            out[f"{palika}-{ward:02d}"] = people
            # NP0327101 lies in district NP0327 and province NP03.
            for code in (palika, palika[:6], palika[:4]):
                out[code] += people
    return dict(out)


# ---------------------------------------------------------------------------
# 2. Hazard values per ward
# ---------------------------------------------------------------------------
def zonal_cells(dataset, geom):
    """Raster cells whose centre is inside the geometry, or every cell it
    touches when the ward is too small to contain a centre."""
    import numpy as np
    from rasterio.features import geometry_mask
    from rasterio.windows import Window, from_bounds

    west, south, east, north = geom.bounds
    window = from_bounds(west, south, east, north, dataset.transform)
    col, row = int(np.floor(window.col_off)), int(np.floor(window.row_off))
    window = Window(col, row, int(np.ceil(window.col_off + window.width)) - col,
                    int(np.ceil(window.row_off + window.height)) - row)
    window = window.intersection(Window(0, 0, dataset.width, dataset.height))
    cells = dataset.read(1, window=window, masked=True)
    for all_touched in (False, True):
        inside = geometry_mask([geom], cells.shape, dataset.window_transform(window),
                               all_touched=all_touched, invert=True)
        if inside.any():
            break
    return cells[inside]


def to_raster_crs(geoms: dict, crs) -> dict:
    """The wards are in longitude and latitude; the landslide map is in metres (UTM)."""
    import numpy as np
    import shapely
    from rasterio.warp import transform

    def project(xy):
        return np.column_stack(transform("EPSG:4326", crs, xy[:, 0], xy[:, 1]))

    return {code: shapely.transform(g, project) for code, g in geoms.items()}


def flood_share(depths) -> float | None:
    """Percent of the land cells under water. Rivers and lakes do not count as land.

    The map has a negative value both where land stays dry and where the model has
    no river, so 0 means "the model shows no river flooding", not "cannot flood"."""
    land = depths[depths < PERMANENT_WATER].compressed()
    return float((land >= MIN_FLOOD_DEPTH_M).mean() * 100) if land.size else None


def landslide_mean(values) -> float | None:
    """Mean susceptibility. The map leaves cells empty across most of the Terai and
    the Kathmandu Valley floor, which are flat, so empty cells count as 0. Averaging
    only the rest would rate a flat ward by the one slope at its edge."""
    return float(values.filled(0).mean()) if values.size else None


def extract_landslide(zip_path: Path) -> Path:
    """Unpack the 1.9 GB raster once, next to its archive: reading parts of it
    inside the archive is far too slow."""
    tif = zip_path.with_suffix(".tif")
    if not tif.exists() or tif.stat().st_mtime < zip_path.stat().st_mtime:
        print(f"Unpacking {tif.name}")
        part = tif.with_suffix(".part")
        with zipfile.ZipFile(zip_path) as zf:
            name = next(n for n in zf.namelist() if n.lower().endswith(".tif"))
            with zf.open(name) as src, open(part, "wb") as out:
                shutil.copyfileobj(src, out, 1 << 20)
        part.replace(tif)
    return tif


def earthquake_values(points, geoms: dict) -> dict[str, float]:
    """Mean of the grid points inside each ward, or the nearest one if there is none."""
    import numpy as np
    from shapely import STRtree
    from shapely.geometry import Point

    pga = np.array([p[2] for p in points])
    tree = STRtree([Point(p[0], p[1]) for p in points])
    out = {}
    for code, geom in geoms.items():
        inside = tree.query(geom, predicate="contains")
        if not len(inside):
            inside = [tree.nearest(geom.representative_point())]
        out[code] = float(pga[inside].mean())
    return out


def read_pga(zip_path: Path) -> list[tuple[float, float, float]]:
    with zipfile.ZipFile(zip_path) as zf:
        name = next(n for n in zf.namelist() if n.lower().endswith(".csv"))
        rows = csv.DictReader(zf.read(name).decode("utf-8-sig").splitlines())
        return [(float(r["lon"]), float(r["lat"]), float(r["PGA-0.1"])) for r in rows]


def percentile_scores(values: dict[str, float | None]) -> dict[str, float | None]:
    """Percentage of the other wards with a lower value. Equal values share a score."""
    from bisect import bisect_left

    known = sorted(v for v in values.values() if v is not None)
    others = max(len(known) - 1, 1)
    return {code: None if v is None else round(bisect_left(known, v) / others * 100, 1)
            for code, v in values.items()}


def build_profiles(flood: dict, landslide: dict, earthquake: dict) -> list[dict]:
    # Rounding first makes tiny differences ties instead of a false ranking.
    flood = {c: None if v is None else round(v, 1) for c, v in flood.items()}
    landslide = {c: None if v is None else round(v, 3) for c, v in landslide.items()}
    earthquake = {c: None if v is None else round(v, 3) for c, v in earthquake.items()}
    scores = [percentile_scores(v) for v in (flood, landslide, earthquake)]
    return [
        dict(
            unit_code=code,
            flood_score=scores[0][code], landslide_score=scores[1][code],
            earthquake_score=scores[2][code],
            # Not measured yet: the old demo values are cleared.
            river_distance_m=None, mean_slope_deg=None, impervious_surface_pct=None,
            indicator_breakdown=json.dumps({
                "method": METHOD,
                "flood_area_pct": flood[code],
                "landslide_susceptibility": landslide[code],
                "earthquake_pga_g": earthquake[code],
            }),
        )
        for code in flood
    ]


# ---------------------------------------------------------------------------
# 3. Database
# ---------------------------------------------------------------------------
UPDATE_POPULATION = text("UPDATE admin_units SET population = :population WHERE unit_code = :code")


def read_units(conn) -> list[dict]:
    rows = conn.execute(text("""
        SELECT unit_code, name_en, admin_level, parent_code,
               CASE WHEN admin_level = 'ward' THEN ST_AsBinary(geom) END AS wkb
        FROM admin_units WHERE unit_code ~ '^NP[0-9]' ORDER BY unit_code
    """)).mappings()
    return [dict(r) for r in rows]


def backup(conn) -> None:
    if conn.execute(text("SELECT to_regclass(:t) IS NOT NULL"),
                    {"t": f"{BACKUP_SCHEMA}.ward_risk_profiles"}).scalar():
        print(f"Backup already present in schema {BACKUP_SCHEMA}; leaving it unchanged")
        return
    conn.execute(text(f"""
        CREATE SCHEMA IF NOT EXISTS {BACKUP_SCHEMA};
        CREATE TABLE {BACKUP_SCHEMA}.ward_risk_profiles AS SELECT * FROM ward_risk_profiles;
        CREATE TABLE {BACKUP_SCHEMA}.unit_population AS SELECT unit_code, population FROM admin_units;
    """))
    print(f"Saved the current population and risk profiles in schema {BACKUP_SCHEMA}")


def restore() -> None:
    with get_engine().begin() as conn:
        if not conn.execute(text("SELECT to_regclass(:t) IS NOT NULL"),
                            {"t": f"{BACKUP_SCHEMA}.ward_risk_profiles"}).scalar():
            sys.exit(f"No backup found in schema {BACKUP_SCHEMA}; nothing to restore.")
        conn.execute(text(f"""
            UPDATE admin_units a SET population = b.population
            FROM {BACKUP_SCHEMA}.unit_population b WHERE b.unit_code = a.unit_code;
            DELETE FROM ward_risk_profiles;
            INSERT INTO ward_risk_profiles
            SELECT b.* FROM {BACKUP_SCHEMA}.ward_risk_profiles b
            JOIN admin_units a ON a.unit_code = b.unit_code;
        """))
        print("Restored the previous population and risk profiles")


# ---------------------------------------------------------------------------
# 4. Commands
# ---------------------------------------------------------------------------
def calculate(units: list[dict], refresh: bool) -> tuple[dict[str, int], list[dict]]:
    import rasterio
    import shapely

    census_files = [download(CENSUS_URL.format(p), RAW_DIR / "census" / f"ward_density_P{p}.xlsx", refresh)
                    for p in range(1, 8)]
    flood_tif = download(FLOOD_URL, RAW_DIR / "flood" / "FU_1in100.tif", refresh)
    quake_zip = download(EARTHQUAKE_URL, RAW_DIR / "earthquake" / "METEOR_SeismicHazard_Nepal.zip", refresh)
    slide_zip = download(LANDSLIDE_URL, RAW_DIR / "landslide" / "LandslideSusceptibility30m.zip", refresh)

    population = population_by_unit(match_palikas(read_census(census_files), units))
    geoms = {u["unit_code"]: shapely.from_wkb(bytes(u["wkb"])) for u in units if u["wkb"]}

    with rasterio.open(flood_tif) as src:
        flood = {code: flood_share(zonal_cells(src, g)) for code, g in geoms.items()}
    with rasterio.open(extract_landslide(slide_zip)) as src:
        landslide = {code: landslide_mean(zonal_cells(src, g))
                     for code, g in to_raster_crs(geoms, src.crs).items()}
    earthquake = earthquake_values(read_pga(quake_zip), geoms)
    return population, build_profiles(flood, landslide, earthquake)


def write_preview(units: list[dict], population: dict, profiles: list[dict]) -> None:
    names = {u["unit_code"]: u["name_en"] for u in units}
    with open(PREVIEW_CSV, "w", newline="", encoding="utf-8") as f:
        out = csv.writer(f)
        out.writerow(["unit_code", "name", "population", "flood_score", "landslide_score",
                      "earthquake_score", "flood_area_pct", "landslide_susceptibility", "earthquake_pga_g"])
        for p in profiles:
            raw = json.loads(p["indicator_breakdown"])
            code = p["unit_code"]
            out.writerow([code, names[code], population.get(code), p["flood_score"], p["landslide_score"],
                          p["earthquake_score"], raw["flood_area_pct"],
                          raw["landslide_susceptibility"], raw["earthquake_pga_g"]])
    print(f"Wrote {PREVIEW_CSV}")


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--dry-run", action="store_true",
                        help="calculate and write a CSV without changing the database")
    parser.add_argument("--restore", action="store_true",
                        help=f"put back the values saved in the {BACKUP_SCHEMA} schema")
    parser.add_argument("--refresh", action="store_true", help="download the sources again")
    args = parser.parse_args(argv)
    if args.restore:
        restore()
        return

    engine = get_engine(executemany_mode="values_plus_batch", executemany_batch_page_size=500)
    with engine.connect() as conn:
        units = read_units(conn)
    wards = [u["unit_code"] for u in units if u["admin_level"] == "ward"]
    if not wards:
        sys.exit("No real wards loaded. Run python -m etl.import_boundaries first.")

    population, profiles = calculate(units, args.refresh)
    known = {u["unit_code"] for u in units}
    rows = [{"code": c, "population": n} for c, n in population.items() if c in known]
    print(f"Population for {sum(c in population for c in wards)} of {len(wards)} wards")
    for key in ("flood_score", "landslide_score", "earthquake_score"):
        print(f"{key}: {sum(p[key] is not None for p in profiles)} of {len(wards)} wards")
    write_preview(units, population, profiles)
    if args.dry_run:
        print("Dry run: the database was not changed")
        return

    with engine.begin() as conn:
        backup(conn)
        conn.execute(UPDATE_POPULATION, rows)
        conn.execute(UPSERT_RISK, profiles)
    print(f"Loaded population for {len(rows)} areas and {len(profiles)} risk profiles")


if __name__ == "__main__":
    main()
