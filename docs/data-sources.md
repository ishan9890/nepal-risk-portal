# Data sources and data quality

| Data | Current state |
|---|---|
| Provinces, districts and palikas | **Real.** Nepal Subnational Administrative Boundaries (COD-AB) from the Survey Department of Nepal and the UN Resident Coordinator's Office, published on [HDX](https://data.humdata.org/dataset/cod-ab-npl). Licence: [CC BY-IGO](https://creativecommons.org/licenses/by/3.0/igo/). 7 provinces, 77 districts and the 753 local levels; the 22 protected areas and lakes in the same layer are skipped. Codes are the Survey Department codes from that dataset. English names only. |
| Wards | **Real, from OpenStreetMap.** No official ward layer is published under an open licence, so wards come from OpenStreetMap (`boundary=administrative`, `admin_level=9`) through the [Geofabrik extract of Nepal](https://download.geofabrik.de/asia/nepal.html). Licence: [ODbL 1.0](https://opendatacommons.org/licenses/odbl/), © OpenStreetMap contributors. Each ward is linked to the palika that contains its interior point. Nepal has 6,743 wards; the December 2026 snapshot gives 6,709, because some ward relations are missing or broken in OpenStreetMap (for example Kathmandu wards 24 and 25). The import lists palikas with gaps. Ward and palika outlines come from different sources, so their edges can differ by a few metres. |
| Nepali names | Provinces: fixed list. Districts, palikas and wards: from OpenStreetMap `name:ne` (or a Devanagari `name`), matched by location. About half the palikas and wards have one; the rest show no Nepali name. |
| Population | **Not available** for the real units: neither source has it, so the drawer shows "unknown". |
| Risk scores and terrain metrics | **Synthetic**, generated deterministically from each ward code. Planned replacement: Urban Atlas Nepal indicators. |
| Incidents | 18 hand-made sample incidents labeled `[SAMPLE]`, plus up to 200 real records pulled from the BIPAD API (`BIPAD-` prefix). BIPAD field names in the mapper come from the API as understood by the author and should be checked against live responses. |
| Rainfall | Live from Open-Meteo, with MET Norway as the second source for the API. Near zero outside the monsoon season (roughly June to September), which is expected. |
| Guidance documents | Illustrative `[SAMPLE]` paragraphs in English and Nepali with no real shelter locations. Verify emergency numbers (100, 101, 102) locally. |

Licence obligations: credit the Survey Department of Nepal and OpenStreetMap contributors wherever the boundaries are shown. Under the ODbL, a public database derived from the OpenStreetMap wards must also be offered under the ODbL.

