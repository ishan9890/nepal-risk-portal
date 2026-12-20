"""
Import real administrative boundaries of Nepal into admin_units.

Sources (see the README section "Data sources and data quality"):

* Provinces, districts and local levels (palikas): the Common Operational
  Dataset (COD-AB) published on HDX by the Survey Department of Nepal and the
  UN Resident Coordinator's Office. Licence: CC BY-IGO.
* Wards: OpenStreetMap (boundary=administrative, admin_level=9), read from the
  Geofabrik extract of Nepal. Licence: ODbL 1.0, (c) OpenStreetMap contributors.
  OSM is also used for the Nepali names of districts and local levels.

Run from the backend folder:

    python -m etl.import_boundaries              # add real units next to the existing ones
    python -m etl.import_boundaries --replace    # also remove the old synthetic units
    python -m etl.import_boundaries --restore    # roll back to the backed-up synthetic units

The script is idempotent. Every database change happens in one transaction.
Before the first change it copies the current admin_units, ward_risk_profiles
and every unit_code reference into the schema "boundary_backup", once, so the
synthetic data can always be restored with --restore.

Downloads are cached in backend/data/raw (ignored by git). Use --refresh to
download them again, or --hdx-zip / --osm-pbf to use files you already have.
"""
import argparse
import json
import sys
import urllib.request
import zipfile
from pathlib import Path

from sqlalchemy import text

from etl.seed import UPSERT_RISK, UPSERT_UNIT, get_engine, make_risk_profile, ne_number

BACKEND_DIR = Path(__file__).resolve().parent.parent
RAW_DIR = BACKEND_DIR / "data" / "raw"

HDX_URL = (
    "https://data.humdata.org/dataset/07db728a-4f0f-4e98-8eb0-8fa9df61f01c/"
    "resource/76bd9ab3-f4b2-462c-8ed5-34de0e0204cd/download/npl_admin_boundaries.geojson.zip"
)
OSM_URL = "https://download.geofabrik.de/asia/nepal-latest.osm.pbf"

BACKUP_SCHEMA = "boundary_backup"

# Seventh character of a local-level source code (for example NP0327101) gives
# its type. Type 5 marks protected areas and lakes, which are not local levels.
PALIKA_TYPES = {
    "1": ("Metropolitan City", "महानगरपालिका"),
    "2": ("Sub-Metropolitan City", "उपमहानगरपालिका"),
    "3": ("Municipality", "नगरपालिका"),
    "4": ("Rural Municipality", "गाउँपालिका"),
}

# The COD-AB has English names only; the seven province names are fixed.
PROVINCE_NE = {
    "NP01": "कोशी",
    "NP02": "मधेश",
    "NP03": "बागमती",
    "NP04": "गण्डकी",
    "NP05": "लुम्बिनी",
    "NP06": "कर्णाली",
    "NP07": "सुदूरपश्चिम",
}

# Codes of real units start with "NP" followed by a digit; the synthetic ones
# start with "NP-". This is how --replace tells the two apart.
IS_REAL = "unit_code ~ '^NP[0-9]'"


# ---------------------------------------------------------------------------
# 1. Downloads
# ---------------------------------------------------------------------------
def download(url: str, dest: Path, refresh: bool) -> Path:
    if dest.exists() and not refresh:
        print(f"Using cached {dest.name}")
        return dest
    dest.parent.mkdir(parents=True, exist_ok=True)
    tmp = dest.with_suffix(dest.suffix + ".part")
    print(f"Downloading {url}")
    req = urllib.request.Request(url, headers={"User-Agent": "nepal-risk-portal-etl"})
    with urllib.request.urlopen(req, timeout=120) as resp, open(tmp, "wb") as out:
        while chunk := resp.read(1 << 20):
            out.write(chunk)
    tmp.replace(dest)
    return dest


# ---------------------------------------------------------------------------
# 2. Read the COD-AB (provinces, districts, local levels)
# ---------------------------------------------------------------------------
def _layer(zf: zipfile.ZipFile, level: int) -> list[dict]:
    return json.loads(zf.read(f"npl_admin{level}.geojson").decode("utf-8"))["features"]


def read_cod_ab(zip_path: Path) -> list[dict]:
    units: list[dict] = []
    with zipfile.ZipFile(zip_path) as zf:
        for f in _layer(zf, 1):
            p = f["properties"]
            units.append(dict(
                unit_code=p["adm1_srcid"], name_en=p["adm1_name"],
                name_ne=PROVINCE_NE.get(p["adm1_srcid"]), admin_level="province",
                parent_code=None, palika_type=None, geojson=json.dumps(f["geometry"]),
            ))
        for f in _layer(zf, 2):
            p = f["properties"]
            units.append(dict(
                unit_code=p["adm2_srcid"], name_en=p["adm2_name"], name_ne=None,
                admin_level="district", parent_code=p["adm1_srcid"], palika_type=None,
                geojson=json.dumps(f["geometry"]),
            ))
        skipped = 0
        for f in _layer(zf, 3):
            p = f["properties"]
            code = p["adm3_srcid"]
            if code[6] not in PALIKA_TYPES:
                skipped += 1
                continue
            units.append(dict(
                unit_code=code, name_en=p["adm3_name"], name_ne=None,
                admin_level="municipality", parent_code=p["adm2_srcid"],
                palika_type=code[6], geojson=json.dumps(f["geometry"]),
            ))
    print(f"COD-AB: read {len(units)} units, skipped {skipped} protected areas and lakes")
    return units


# ---------------------------------------------------------------------------
# 3. Read OpenStreetMap (wards, plus Nepali names of districts and palikas)
# ---------------------------------------------------------------------------
def _ward_number(tags: dict) -> int | None:
    for raw in (tags.get("ward"), tags.get("name", "").rsplit("-", 1)[-1]):
        try:
            return int(str(raw).strip())
        except (TypeError, ValueError):
            continue
    return None


def _nepali_name(tags: dict) -> str | None:
    """name:ne, or the plain name when it is already written in Devanagari."""
    if tags.get("name:ne"):
        return tags["name:ne"]
    name = tags.get("name") or ""
    return name if any("\u0900" <= ch <= "\u097f" for ch in name) else None


def read_osm(pbf_path: Path) -> list[dict]:
    import osmium  # imported here so the rest of the module works without it

    wkb = osmium.geom.WKBFactory()
    processor = (
        osmium.FileProcessor(str(pbf_path))
        .with_areas(osmium.filter.TagFilter(("boundary", "administrative")))
        .with_filter(osmium.filter.EntityFilter(osmium.osm.AREA))
        .with_filter(osmium.filter.TagFilter(
            ("admin_level", "6"), ("admin_level", "7"), ("admin_level", "9")
        ))
    )
    rows: list[dict] = []
    bad = 0
    for area in processor:
        tags = dict(area.tags)
        if tags.get("boundary") != "administrative":
            continue
        try:
            geom = wkb.create_multipolygon(area)
        except RuntimeError:
            bad += 1
            continue
        rows.append(dict(
            osm_id=area.orig_id(),
            admin_level=int(tags["admin_level"]),
            name=tags.get("name"),
            name_ne=_nepali_name(tags),
            ward_no=_ward_number(tags) if tags["admin_level"] == "9" else None,
            wkb=geom,
        ))
    counts = {lvl: sum(r["admin_level"] == lvl for r in rows) for lvl in (6, 7, 9)}
    print(f"OSM: read {counts[9]} wards, {counts[7]} palikas and {counts[6]} districts "
          f"({bad} areas could not be assembled)")
    return rows


# ---------------------------------------------------------------------------
# 4. SQL
# ---------------------------------------------------------------------------
# Repair invalid rings and keep only polygons, as a MULTIPOLYGON.
CLEAN = "ST_Multi(ST_CollectionExtract(ST_MakeValid({}), 3))"

CREATE_STAGING = """
    CREATE TEMP TABLE stg_cod (
        unit_code text PRIMARY KEY, name_en text, name_ne text, admin_level text,
        parent_code text, palika_type text, geom geometry(MultiPolygon, 4326)
    ) ON COMMIT DROP;
    CREATE TEMP TABLE stg_osm (
        osm_id bigint, admin_level int, name text, name_ne text, ward_no int,
        geom geometry(MultiPolygon, 4326)
    ) ON COMMIT DROP;
"""

INSERT_COD = text(f"""
    INSERT INTO stg_cod VALUES
        (:unit_code, :name_en, :name_ne, :admin_level, :parent_code, :palika_type,
         {CLEAN.format("ST_SetSRID(ST_GeomFromGeoJSON(:geojson), 4326)")})
""")

INSERT_OSM = text(f"""
    INSERT INTO stg_osm VALUES
        (:osm_id, :admin_level, :name, :name_ne, :ward_no,
         {CLEAN.format("ST_GeomFromWKB(decode(:wkb, 'hex'), 4326)")})
""")

# Nepali names: the OSM district or palika whose interior point falls inside
# the COD-AB polygon. A palika name gets its Nepali type word if OSM omits it.
FILL_NEPALI_NAMES = text("""
    UPDATE stg_cod c SET name_ne = CASE
            WHEN c.admin_level = 'district' THEN o.name_ne
            WHEN o.name_ne LIKE '%पालिका%' THEN o.name_ne
            ELSE o.name_ne || ' ' || CASE c.palika_type
                WHEN '1' THEN 'महानगरपालिका' WHEN '2' THEN 'उपमहानगरपालिका'
                WHEN '3' THEN 'नगरपालिका' ELSE 'गाउँपालिका' END
        END
    FROM (
        SELECT DISTINCT ON (c2.unit_code) c2.unit_code, o.name_ne
        FROM stg_cod c2
        JOIN stg_osm o
          ON o.admin_level = CASE c2.admin_level WHEN 'district' THEN 6 ELSE 7 END
         AND o.name_ne IS NOT NULL
         AND ST_Contains(c2.geom, ST_PointOnSurface(o.geom))
        WHERE c2.admin_level IN ('district', 'municipality')
        ORDER BY c2.unit_code, ST_Area(ST_Intersection(c2.geom, o.geom)) DESC
    ) o
    WHERE o.unit_code = c.unit_code
""")

# Each OSM ward belongs to the palika that contains its interior point. If two
# OSM wards claim the same palika and number, the larger one wins.
SELECT_WARDS = text("""
    SELECT DISTINCT ON (m.unit_code, o.ward_no)
           m.unit_code || '-' || lpad(o.ward_no::text, 2, '0') AS unit_code,
           m.unit_code AS parent_code, m.name_en AS palika_en, m.name_ne AS palika_ne,
           o.ward_no, ST_AsText(o.geom) AS wkt
    FROM stg_osm o
    JOIN stg_cod m
      ON m.admin_level = 'municipality'
     AND ST_Contains(m.geom, ST_PointOnSurface(o.geom))
    WHERE o.admin_level = 9 AND o.ward_no IS NOT NULL
    ORDER BY m.unit_code, o.ward_no, ST_Area(o.geom) DESC
""")

UNMATCHED_WARDS = text("""
    SELECT count(*) FROM stg_osm o
    WHERE o.admin_level = 9 AND (o.ward_no IS NULL OR NOT EXISTS (
        SELECT 1 FROM stg_cod m WHERE m.admin_level = 'municipality'
          AND ST_Contains(m.geom, ST_PointOnSurface(o.geom))))
""")

# Palikas whose ward numbers have gaps, for example a ward missing from OSM.
WARD_GAPS = text("""
    SELECT m.unit_code, m.name_en, count(w.unit_code) AS found,
           max(split_part(w.unit_code, '-', 2)::int) AS highest
    FROM admin_units m
    JOIN admin_units w ON w.parent_code = m.unit_code AND w.admin_level = 'ward'
    WHERE m.admin_level = 'municipality' AND m.unit_code ~ '^NP[0-9]'
    GROUP BY m.unit_code, m.name_en
    HAVING count(w.unit_code) < max(split_part(w.unit_code, '-', 2)::int)
    ORDER BY m.unit_code
""")

# The units are written through etl.seed.UPSERT_UNIT, which expects WKT.
SELECT_COD_FOR_UPSERT = text("""
    SELECT unit_code, name_en, name_ne, admin_level, parent_code, palika_type,
           ST_AsText(geom) AS wkt
    FROM stg_cod ORDER BY unit_code
""")

# Most specific unit at a point, the same rule as GET /admin-units/locate.
LOCATE = """
    (SELECT a.unit_code FROM admin_units a
     WHERE a.{condition}
       AND ST_DWithin(a.geom, {point}, 0.00001)
     ORDER BY CASE a.admin_level WHEN 'ward' THEN 1 WHEN 'municipality' THEN 2
                                 WHEN 'district' THEN 3 ELSE 4 END,
              ST_Distance(a.geom, {point}), a.unit_code
     LIMIT 1)
"""


def backup(conn) -> None:
    exists = conn.execute(text(
        "SELECT to_regclass(:t) IS NOT NULL"), {"t": f"{BACKUP_SCHEMA}.admin_units"}).scalar()
    if exists:
        print(f"Backup already present in schema {BACKUP_SCHEMA}; leaving it unchanged")
        return
    conn.execute(text(f"""
        CREATE SCHEMA IF NOT EXISTS {BACKUP_SCHEMA};
        CREATE TABLE {BACKUP_SCHEMA}.admin_units AS SELECT * FROM admin_units;
        CREATE TABLE {BACKUP_SCHEMA}.ward_risk_profiles AS SELECT * FROM ward_risk_profiles;
        CREATE TABLE {BACKUP_SCHEMA}.incident_units AS
            SELECT external_id, unit_code FROM disaster_incidents;
        CREATE TABLE {BACKUP_SCHEMA}.report_units AS
            SELECT id, unit_code FROM citizen_reports;
        CREATE TABLE {BACKUP_SCHEMA}.document_units AS
            SELECT id, unit_code FROM drr_documents;
    """))
    n = conn.execute(text(f"SELECT count(*) FROM {BACKUP_SCHEMA}.admin_units")).scalar()
    print(f"Backed up {n} admin units and their references to schema {BACKUP_SCHEMA}")


def repoint_references(conn) -> None:
    """Point incidents and citizen reports at the real unit at their location."""
    for table in ("disaster_incidents", "citizen_reports"):
        point = f"{table}.location"
        conn.execute(text(
            f"UPDATE {table} SET unit_code = {LOCATE.format(condition=IS_REAL, point=point)} "
            f"WHERE location IS NOT NULL"
        ))


def remove_synthetic_units(conn) -> int:
    """Delete every synthetic unit, after clearing the references to it."""
    for table in ("disaster_incidents", "citizen_reports", "drr_documents"):
        conn.execute(text(f"UPDATE {table} SET unit_code = NULL WHERE NOT {IS_REAL}"))
    conn.execute(text(f"DELETE FROM ward_risk_profiles WHERE NOT {IS_REAL}"))
    return conn.execute(text(f"DELETE FROM admin_units WHERE NOT {IS_REAL}")).rowcount


def print_counts(conn) -> None:
    print("Rows now in the database:")
    for level, n in conn.execute(text(
        "SELECT admin_level, count(*) FROM admin_units GROUP BY admin_level ORDER BY 2"
    )):
        print(f"  admin_units [{level}]: {n}")
    n = conn.execute(text("SELECT count(*) FROM ward_risk_profiles")).scalar()
    print(f"  ward_risk_profiles: {n}")
    n = conn.execute(text("SELECT count(*) FROM disaster_incidents WHERE unit_code IS NULL")).scalar()
    print(f"Incidents that matched no area: {n}")


# ---------------------------------------------------------------------------
# 5. Commands
# ---------------------------------------------------------------------------
def import_real(args) -> None:
    hdx_zip = args.hdx_zip or download(HDX_URL, RAW_DIR / "npl_admin_boundaries.geojson.zip", args.refresh)
    pbf = args.osm_pbf or download(OSM_URL, RAW_DIR / "nepal-latest.osm.pbf", args.refresh)

    cod_units = read_cod_ab(hdx_zip)
    osm_rows = read_osm(pbf)
    for r in osm_rows:
        r["wkb"] = r["wkb"] if isinstance(r["wkb"], str) else r["wkb"].hex()

    # Send many-row statements in batches: row by row, thousands of large
    # polygons take far longer over a remote connection.
    engine = get_engine(executemany_mode="values_plus_batch", executemany_batch_page_size=50)
    with engine.begin() as conn:
        backup(conn)

        conn.execute(text(CREATE_STAGING))
        conn.execute(INSERT_COD, cod_units)
        conn.execute(INSERT_OSM, osm_rows)
        conn.execute(FILL_NEPALI_NAMES)

        units = []
        for r in conn.execute(SELECT_COD_FOR_UPSERT).mappings():
            name_en = r["name_en"]
            if r["admin_level"] == "municipality":
                name_en = f"{name_en} {PALIKA_TYPES[r['palika_type']][0]}"
            units.append(dict(
                unit_code=r["unit_code"], name_en=name_en, name_ne=r["name_ne"],
                admin_level=r["admin_level"], parent_code=r["parent_code"],
                population=None, wkt=r["wkt"],
            ))
        for w in conn.execute(SELECT_WARDS).mappings():
            ne = f"{w['palika_ne']} वडा {ne_number(w['ward_no'])}" if w["palika_ne"] else None
            units.append(dict(
                unit_code=w["unit_code"], name_en=f"{w['palika_en']} Ward {w['ward_no']}",
                name_ne=ne, admin_level="ward", parent_code=w["parent_code"],
                population=None, wkt=w["wkt"],
            ))
        unmatched = conn.execute(UNMATCHED_WARDS).scalar()

        # Parents first, so the hierarchy is always complete.
        order = {"province": 0, "district": 1, "municipality": 2, "ward": 3}
        units.sort(key=lambda u: (order[u["admin_level"]], u["unit_code"]))
        conn.execute(UPSERT_UNIT, units)

        # Risk scores stay synthetic for now: one deterministic profile per ward.
        ward_codes = [u["unit_code"] for u in units if u["admin_level"] == "ward"]
        conn.execute(UPSERT_RISK, [make_risk_profile(c) for c in ward_codes])

        print(f"Upserted {len(units)} real units ({len(ward_codes)} wards); "
              f"{unmatched} OSM wards had no palika or ward number and were skipped")

        gaps = conn.execute(WARD_GAPS).mappings().all()
        if gaps:
            print(f"{len(gaps)} palikas have gaps in their ward numbers, for example:")
            for g in gaps[:10]:
                print(f"  {g['unit_code']} {g['name_en']}: {g['found']} of {g['highest']}")

        if args.replace:
            repoint_references(conn)
            removed = remove_synthetic_units(conn)
            print(f"Removed {removed} synthetic units")
        else:
            n = conn.execute(text(
                f"SELECT count(*) FROM admin_units WHERE NOT {IS_REAL}")).scalar()
            print(f"{n} synthetic units are still loaded; run with --replace to remove them")

        print_counts(conn)


def restore(_args) -> None:
    with get_engine().begin() as conn:
        exists = conn.execute(text(
            "SELECT to_regclass(:t) IS NOT NULL"), {"t": f"{BACKUP_SCHEMA}.admin_units"}).scalar()
        if not exists:
            sys.exit(f"No backup found in schema {BACKUP_SCHEMA}; nothing to restore.")

        conn.execute(text(f"""
            INSERT INTO admin_units
                (unit_code, name_en, name_ne, admin_level, parent_code, population, geom)
            SELECT unit_code, name_en, name_ne, admin_level, parent_code, population, geom
            FROM {BACKUP_SCHEMA}.admin_units
            ON CONFLICT (unit_code) DO UPDATE SET
                name_en = EXCLUDED.name_en, name_ne = EXCLUDED.name_ne,
                admin_level = EXCLUDED.admin_level, parent_code = EXCLUDED.parent_code,
                population = EXCLUDED.population, geom = EXCLUDED.geom;

            INSERT INTO ward_risk_profiles
            SELECT * FROM {BACKUP_SCHEMA}.ward_risk_profiles
            ON CONFLICT (unit_code) DO NOTHING;
        """))

        # Remove every unit that was not in the backup, with its references.
        backed_up = f"SELECT unit_code FROM {BACKUP_SCHEMA}.admin_units"
        for table in ("disaster_incidents", "citizen_reports", "drr_documents"):
            conn.execute(text(
                f"UPDATE {table} SET unit_code = NULL WHERE unit_code NOT IN ({backed_up})"))
        conn.execute(text(f"DELETE FROM ward_risk_profiles WHERE unit_code NOT IN ({backed_up})"))
        removed = conn.execute(text(
            f"DELETE FROM admin_units WHERE unit_code NOT IN ({backed_up})")).rowcount

        # Put the original references back. Incidents added after the backup
        # are matched to the restored units by location.
        conn.execute(text(f"""
            UPDATE disaster_incidents d SET unit_code = b.unit_code
            FROM {BACKUP_SCHEMA}.incident_units b WHERE b.external_id = d.external_id;
            UPDATE citizen_reports r SET unit_code = b.unit_code
            FROM {BACKUP_SCHEMA}.report_units b WHERE b.id = r.id;
            UPDATE drr_documents d SET unit_code = b.unit_code
            FROM {BACKUP_SCHEMA}.document_units b WHERE b.id = d.id;
        """))
        conn.execute(text(
            f"UPDATE disaster_incidents SET unit_code = "
            f"{LOCATE.format(condition='unit_code IS NOT NULL', point='disaster_incidents.location')} "
            f"WHERE location IS NOT NULL AND external_id NOT IN "
            f"(SELECT external_id FROM {BACKUP_SCHEMA}.incident_units)"))

        print(f"Restored the backed-up units and removed {removed} others")
        print_counts(conn)


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--replace", action="store_true",
                        help="remove the synthetic units after loading the real ones")
    parser.add_argument("--restore", action="store_true",
                        help="roll back to the units saved in the boundary_backup schema")
    parser.add_argument("--refresh", action="store_true", help="download the sources again")
    parser.add_argument("--hdx-zip", type=Path, help="local copy of the COD-AB GeoJSON zip")
    parser.add_argument("--osm-pbf", type=Path, help="local copy of the Nepal OSM extract")
    args = parser.parse_args(argv)

    if args.restore:
        restore(args)
    else:
        import_real(args)


if __name__ == "__main__":
    main()
