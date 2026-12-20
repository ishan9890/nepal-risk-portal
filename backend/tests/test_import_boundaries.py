"""Offline tests for the boundary import helpers (no network, no database)."""
import json
import zipfile

from etl.import_boundaries import PALIKA_TYPES, _nepali_name, _ward_number, read_cod_ab

SQUARE = {"type": "MultiPolygon", "coordinates": [[[[85, 27], [86, 27], [86, 28], [85, 28], [85, 27]]]]}


def _feature(**props):
    return {"type": "Feature", "properties": props, "geometry": SQUARE}


def _write_cod_zip(path):
    layers = {
        1: [_feature(adm1_srcid="NP03", adm1_name="Bagmati")],
        2: [_feature(adm2_srcid="NP0327", adm2_name="Kathmandu", adm1_srcid="NP03")],
        3: [
            _feature(adm3_srcid="NP0327101", adm3_name="Kathmandu", adm2_srcid="NP0327"),
            _feature(adm3_srcid="NP0327302", adm3_name="Tokha", adm2_srcid="NP0327"),
            # Type 5: a protected area, which is not a local level.
            _feature(adm3_srcid="NP0335501", adm3_name="Chitwan National Park", adm2_srcid="NP0335"),
        ],
    }
    with zipfile.ZipFile(path, "w") as zf:
        for level, features in layers.items():
            zf.writestr(f"npl_admin{level}.geojson",
                        json.dumps({"type": "FeatureCollection", "features": features}))


def test_read_cod_ab_builds_the_hierarchy(tmp_path):
    path = tmp_path / "cod.zip"
    _write_cod_zip(path)
    units = {u["unit_code"]: u for u in read_cod_ab(path)}

    assert set(units) == {"NP03", "NP0327", "NP0327101", "NP0327302"}
    assert units["NP03"]["admin_level"] == "province"
    assert units["NP03"]["name_ne"] == "बागमती"
    assert units["NP0327"]["parent_code"] == "NP03"
    assert units["NP0327101"]["admin_level"] == "municipality"
    assert units["NP0327101"]["parent_code"] == "NP0327"
    assert units["NP0327101"]["palika_type"] == "1"
    assert units["NP0327302"]["palika_type"] == "3"
    assert json.loads(units["NP0327"]["geojson"])["type"] == "MultiPolygon"


def test_palika_types_cover_the_753_local_levels():
    assert PALIKA_TYPES["1"][0] == "Metropolitan City"
    assert PALIKA_TYPES["4"] == ("Rural Municipality", "गाउँपालिका")
    assert "5" not in PALIKA_TYPES


def test_ward_number_prefers_the_ward_tag():
    assert _ward_number({"ward": "6", "name": "Mahankal-06"}) == 6


def test_ward_number_falls_back_to_the_name_suffix():
    assert _ward_number({"name": "Rainadevi Chhahara-08"}) == 8


def test_ward_number_reads_nepali_digits():
    assert _ward_number({"name": "भक्तपुर-०७"}) == 7


def test_nepali_name_prefers_the_name_ne_tag():
    assert _nepali_name({"name": "Tokha", "name:ne": "टोखा"}) == "टोखा"


def test_nepali_name_uses_a_devanagari_name():
    assert _nepali_name({"name": "यसोधरा"}) == "यसोधरा"


def test_nepali_name_ignores_latin_names():
    assert _nepali_name({"name": "Bihadi"}) is None


def test_ward_number_missing():
    assert _ward_number({"name": "Somewhere"}) is None
    assert _ward_number({"ward": "", "name": ""}) is None
