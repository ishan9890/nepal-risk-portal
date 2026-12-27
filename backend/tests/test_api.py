import pytest


def test_health(client):
    r = client.get("/api/v1/health")
    assert r.status_code == 200
    assert r.json()["status"] == "ok"
    assert "3." in r.json()["postgis"]


# Codes follow the Survey Department scheme: NP03 is Bagmati Province, NP0327
# Kathmandu District, NP0327101 Kathmandu Metropolitan City and NP0327101-04
# its ward 4.
KATHMANDU_MC = "NP0327101"
BHAKTAPUR_MUNICIPALITY = "NP0326303"


@pytest.mark.parametrize("level,count", [("province", 7), ("district", 77), ("municipality", 753)])
def test_official_unit_counts(client, level, count):
    r = client.get("/api/v1/admin-units", params={"level": level, "simplify": 0.01})
    assert r.status_code == 200
    assert len(r.json()["features"]) == count


def test_list_wards_is_valid_geojson(client):
    r = client.get("/api/v1/admin-units", params={"level": "ward", "simplify": 0.001})
    assert r.status_code == 200
    body = r.json()
    assert body["type"] == "FeatureCollection"
    # Nepal has 6,743 wards; a few are missing from OpenStreetMap.
    assert 6600 <= len(body["features"]) <= 6743
    feature = body["features"][0]
    assert feature["geometry"]["type"] == "MultiPolygon"
    # Real, modelled profiles name their method (etl.import_risk).
    assert feature["properties"]["indicator_breakdown"]["method"]
    assert 0 <= feature["properties"]["flood_score"] <= 100


def test_list_filtered_by_parent(client):
    r = client.get(
        "/api/v1/admin-units",
        params={"level": "ward", "parent_code": BHAKTAPUR_MUNICIPALITY},
    )
    codes = [f["id"] for f in r.json()["features"]]
    assert codes == [f"{BHAKTAPUR_MUNICIPALITY}-{n:02d}" for n in range(1, 11)]


@pytest.mark.parametrize(
    "level,parent,count,child",
    [
        ("district", "NP03", 13, "NP0327"),
        ("municipality", "NP0327", 11, KATHMANDU_MC),
        ("ward", KATHMANDU_MC, 30, f"{KATHMANDU_MC}-11"),  # wards 24 and 25 are not in OpenStreetMap
    ],
)
def test_drill_down_loads_only_the_children(client, level, parent, count, child):
    r = client.get(
        "/api/v1/admin-units",
        params={"level": level, "parent_code": parent, "simplify": 0.001},
    )
    assert r.status_code == 200
    features = r.json()["features"]
    assert len(features) == count
    assert {f["properties"]["parent_code"] for f in features} == {parent}
    assert child in {f["id"] for f in features}


def test_simplify_reduces_the_geometry(client):
    params = {"level": "municipality", "parent_code": "NP0327"}
    full = client.get("/api/v1/admin-units", params=params).content
    simple = client.get("/api/v1/admin-units", params={**params, "simplify": 0.001}).content
    assert len(simple) < len(full) / 2


def test_simplify_out_of_range_is_rejected(client):
    r = client.get("/api/v1/admin-units", params={"level": "ward", "simplify": 1})
    assert r.status_code == 422


def test_full_detail_needs_a_parent(client):
    r = client.get("/api/v1/admin-units", params={"level": "ward"})
    assert r.status_code == 422


def test_invalid_level_is_rejected(client):
    r = client.get("/api/v1/admin-units", params={"level": "banana"})
    assert r.status_code == 422


def test_locate_returns_a_ward(client):
    # A point well inside Kathmandu ward 11 (Thapathali), not on an edge.
    r = client.get("/api/v1/admin-units/locate", params={"lat": 27.6930, "lon": 85.3250})
    assert r.status_code == 200
    assert r.json()["admin_level"] == "ward"
    assert r.json()["unit_code"] == f"{KATHMANDU_MC}-11"
    assert r.json()["parent_code"] == KATHMANDU_MC


def test_locate_on_ward_edge_still_returns_a_ward(client):
    # A vertex shared by Kathmandu wards 11, 28 and 29. Regression test for
    # points on an edge resolving to the municipality instead of a ward.
    r = client.get("/api/v1/admin-units/locate", params={"lat": 27.6983173, "lon": 85.3215809})
    assert r.status_code == 200
    assert r.json()["admin_level"] == "ward"
    assert r.json()["parent_code"] == KATHMANDU_MC


def test_locate_outside_nepal_is_404(client):
    r = client.get("/api/v1/admin-units/locate", params={"lat": 51.5, "lon": -0.12})
    assert r.status_code == 404


def test_unit_detail(client):
    r = client.get(f"/api/v1/admin-units/{KATHMANDU_MC}")
    assert r.status_code == 200
    body = r.json()
    assert body["unit"]["name_en"] == "Kathmandu Metropolitan City"
    assert body["unit"]["name_ne"].endswith("महानगरपालिका")
    assert body["unit"]["parent_code"] == "NP0327"
    assert body["unit"]["population"] == 862400  # 2021 census
    assert body["incident_summary"]["incidents"] > 0
    assert 27.6 < body["center"]["lat"] < 27.8 and 85.2 < body["center"]["lon"] < 85.4


def test_synthetic_units_are_gone(client):
    assert client.get("/api/v1/admin-units/NP-M-KATHMANDU-MC").status_code == 404


def test_unknown_unit_is_404(client):
    assert client.get("/api/v1/admin-units/DOES-NOT-EXIST").status_code == 404

def test_weather_unknown_unit_is_404(client):
    assert client.get("/api/v1/weather/DOES-NOT-EXIST").status_code == 404


def test_classify_rainfall():
    from app.services.weather import classify_rainfall
    assert classify_rainfall(10) == "low"
    assert classify_rainfall(60) == "moderate"
    assert classify_rainfall(150) == "high"
    assert classify_rainfall(250) == "extreme"

def test_to_pgvector_format():
    from app.services.embeddings import to_pgvector
    assert to_pgvector([0.5, -1]) == "[0.50000000,-1.00000000]"


def test_document_search_requires_a_query(client):
    assert client.get("/api/v1/documents/search").status_code == 422