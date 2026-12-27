# Data sources and data quality

| Data | Current state |
|---|---|
| Provinces, districts and palikas | **Real.** Nepal Subnational Administrative Boundaries (COD-AB) from the Survey Department of Nepal and the UN Resident Coordinator's Office, published on [HDX](https://data.humdata.org/dataset/cod-ab-npl). Licence: [CC BY-IGO](https://creativecommons.org/licenses/by/3.0/igo/). 7 provinces, 77 districts and the 753 local levels; the 22 protected areas and lakes in the same layer are skipped. Codes are the Survey Department codes from that dataset. English names only. |
| Wards | **Real, from OpenStreetMap.** No official ward layer is published under an open licence, so wards come from OpenStreetMap (`boundary=administrative`, `admin_level=9`) through the [Geofabrik extract of Nepal](https://download.geofabrik.de/asia/nepal.html). Licence: [ODbL 1.0](https://opendatacommons.org/licenses/odbl/), © OpenStreetMap contributors. Each ward is linked to the palika that contains its interior point. Nepal has 6,743 wards; the December 2026 snapshot gives 6,709, because some ward relations are missing or broken in OpenStreetMap (for example Kathmandu wards 24 and 25). The import lists palikas with gaps. Ward and palika outlines come from different sources, so their edges can differ by a few metres. |
| Nepali names | Provinces: fixed list. Districts, palikas and wards: from OpenStreetMap `name:ne` (or a Devanagari `name`), matched by location. About half the palikas and wards have one; the rest show no Nepali name. |
| Population | **Real.** National Population and Housing Census 2021, Table 35 (ward level population), from the [National Statistics Office](https://censusresults.nsonepal.gov.np/downloads/ward?type=data). The site says "All rights reserved" and states no reuse terms, so the files are not in this repository; the import downloads them from the source. Palikas are matched by district and name, and totals of palikas, districts and provinces are sums of their wards. |
| Flood score | **Modelled.** [METEOR / Fathom](https://zenodo.org/records/19053959) river flood depth (undefended, 1-in-100-year event) on a 90 m grid. Licence: [ODbL](https://opendatacommons.org/licenses/odbl/). |
| Landslide score | **Modelled.** [Kincey et al. (2023)](https://zenodo.org/records/8307964) susceptibility to rainfall-triggered landslides on a 30 m grid. Licence: [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). |
| Earthquake score | **Modelled.** [METEOR / GEM](https://zenodo.org/records/19002227) peak ground acceleration with a 10% chance of being exceeded in 50 years, on a grid of 0.025 degrees (about 2.8 km). Licence: [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/), so **non-commercial use only**. |
| Incidents | 18 hand-made sample incidents labeled `[SAMPLE]`, plus up to 200 real records pulled from the BIPAD API (`BIPAD-` prefix). BIPAD field names in the mapper come from the API as understood by the author and should be checked against live responses. |
| Rainfall | Live from Open-Meteo, with MET Norway as the second source for the API. Near zero outside the monsoon season (roughly June to September), which is expected. |
| Guidance documents | Illustrative `[SAMPLE]` paragraphs in English and Nepali with no real shelter locations. Verify emergency numbers (100, 101, 102) locally. |

## How the hazard scores work

`python -m etl.import_risk` measures one value per ward for each hazard:

| Hazard | Value |
|---|---|
| Flood | Share of the ward's land under at least 10 cm of water. Rivers and lakes do not count as land. |
| Landslide | Mean susceptibility of the ward, from 0 to 1. Land the map leaves empty counts as 0. |
| Earthquake | Mean peak ground acceleration in g: the grid points inside the ward, or the nearest one when there is none |

The score is the percentage of wards with a lower value, so 80 means higher than 80% of Nepal's wards. The ward colour is the average of the three scores, weighted by the sliders. Read the scores with these limits in mind:

- They compare wards with each other. They are not probabilities, and not an official risk rating.
- They describe the hazard only, not how many people or buildings are exposed or how well prepared they are.
- A low score does not mean safe. The flood model covers rivers, not flooding from heavy rain alone, and its authors do not recommend it for detailed local assessments. A flood value of 0 means the model shows no river flooding there.
- The earthquake grid is coarser than many wards, so neighbouring wards often share nearly the same value. Local soil is not included.
- The landslide map is empty across most of the Terai and the floor of the Kathmandu Valley. The portal reads this as flat land with no landslide hazard. That reading comes from where the gaps are, not from the map's documentation.
- The landslide model covers landslides triggered by rain, not by earthquakes.

## Licence obligations

Credit the Survey Department of Nepal and OpenStreetMap contributors wherever the boundaries are shown. Under the ODbL, a public database derived from the OpenStreetMap wards must also be offered under the ODbL. The same applies to the METEOR flood map. Credit all three hazard sources where the scores are shown.

