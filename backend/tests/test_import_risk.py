"""Offline tests for the population and hazard import (no network, no database)."""
import json

import pytest

from etl.import_risk import (
    build_profiles, match_palikas, name_key, percentile_scores, population_by_unit,
)

UNITS = [
    {"unit_code": "NP0323", "name_en": "Sindhupalchok", "admin_level": "district", "parent_code": "NP03"},
    {"unit_code": "NP0323301", "name_en": "Melamchi Municipality", "admin_level": "municipality",
     "parent_code": "NP0323"},
    {"unit_code": "NP0323402", "name_en": "Helambu Rural Municipality", "admin_level": "municipality",
     "parent_code": "NP0323"},
]


@pytest.mark.parametrize("census,ours", [
    ("Solu DhudhakundaMunicipality", "Solu Dhudhakunda Municipality"),
    ("lekabeshiMunicipality", "Lekabeshi Municipality"),
    ("KathmanduMetropolitian City", "Kathmandu Metropolitan City"),
    ("DharanSub-Metropolitian City", "Dharan Sub-Metropolitan City"),
    ("GhyanglekhaGaunpalika", "Ghyanglekha Rural Municipality"),
    ("NAWALPARASI (EAST)", "Nawalparasi East"),
])
def test_name_key_ignores_type_spacing_and_case(census, ours):
    assert name_key(census) == name_key(ours)


def test_palikas_match_by_name_then_by_closest_spelling():
    census = {("sindhupalchok", "melanchi"): {1: 100, 2: 50}, ("sindhupalchok", "helambu"): {1: 10}}
    assert match_palikas(census, UNITS) == {"NP0323301": {1: 100, 2: 50}, "NP0323402": {1: 10}}


def test_unrelated_names_are_not_matched():
    assert match_palikas({("sindhupalchok", "xyz"): {1: 100}}, UNITS) == {}


def test_population_adds_up_to_the_areas_above():
    pop = population_by_unit({"NP0323301": {1: 100, 2: 50}, "NP0323402": {1: 10}})
    assert pop["NP0323301-02"] == 50
    assert pop["NP0323301"] == 150
    assert pop["NP0323"] == pop["NP03"] == 160


def test_score_is_the_share_of_wards_with_a_lower_value():
    scores = percentile_scores({"a": 0, "b": 0, "c": 5, "d": 7, "e": 9, "f": None})
    assert scores == {"a": 0, "b": 0, "c": 50, "d": 75, "e": 100, "f": None}


def test_profile_names_its_method_and_clears_the_demo_terrain():
    profile, _ = build_profiles({"a": 12.345, "b": 0.0}, {"a": None, "b": 0.5}, {"a": 0.4, "b": 0.3})
    values = json.loads(profile["indicator_breakdown"])
    assert values["method"]
    assert values["flood_area_pct"] == 12.3
    assert profile["flood_score"] == 100
    assert profile["landslide_score"] is None
    assert profile["river_distance_m"] is None


# The raster helpers need the packages from requirements-etl.txt.
def test_flood_share_counts_flooded_land_only():
    np = pytest.importorskip("numpy")
    from etl.import_risk import flood_share

    # Dry, shallow, flooded, flooded, lake
    assert flood_share(np.ma.array([-9999, 0.05, 0.5, 2.0, 999])) == 50
    assert flood_share(np.ma.array([999.0])) is None


def test_landslide_mean_counts_empty_cells_as_zero():
    np = pytest.importorskip("numpy")
    from etl.import_risk import landslide_mean

    assert landslide_mean(np.ma.array([0.4, 0.6, 9, 9], mask=[0, 0, 1, 1])) == 0.25
    assert landslide_mean(np.ma.array([9.0], mask=[1])) == 0


def test_zonal_cells_reads_only_the_ward(tmp_path):
    np = pytest.importorskip("numpy")
    rasterio = pytest.importorskip("rasterio")
    from rasterio.transform import from_origin
    from shapely.geometry import box

    from etl.import_risk import zonal_cells

    path = tmp_path / "grid.tif"
    with rasterio.open(path, "w", driver="GTiff", width=4, height=4, count=1, dtype="float32",
                       crs="EPSG:4326", transform=from_origin(80, 30, 1, 1)) as dst:
        dst.write(np.arange(16, dtype="float32").reshape(4, 4), 1)
    with rasterio.open(path) as src:
        assert sorted(zonal_cells(src, box(81, 28, 83, 30))) == [1, 2, 5, 6]
        # Smaller than a cell and away from its centre: the cell it touches.
        assert list(zonal_cells(src, box(80.1, 29.8, 80.2, 29.9))) == [0]
