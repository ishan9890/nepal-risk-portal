"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import {
  boundsOf,
  fetchChildren,
  levelFor,
  type MapView,
  type UnitCollection,
  type UnitProperties,
} from "@/lib/admin";
import { HAZARD_LABELS, type Pin, type PublicReport, type PublicReports } from "@/lib/reports";
import { computeScore, type Weights } from "@/lib/risk";
import Breadcrumb from "./Breadcrumb";

const PRESETS: Record<string, MapView> = {
  "All Nepal": { path: [] },
  // The valley spans three districts of Bagmati.
  "Kathmandu Valley": {
    path: [{ code: "NP03", name: "Bagmati" }],
    focus: [85.2, 27.6, 85.5, 27.8],
  },
};

// The free API host sleeps when idle, so the first request can take about a minute.
const SLOW_LOAD_MS = 4000;

/** Close enough to put a pin on the right street. */
const PIN_ZOOM = 14;

/** Height of the report form where it covers the lower part of the map, as on a phone. */
function coveredHeight(map: maplibregl.Map): number {
  const { clientWidth, clientHeight } = map.getContainer();
  return clientWidth < 640 ? clientHeight * 0.6 : 0;
}

const EMPTY: UnitCollection = { type: "FeatureCollection", features: [] };

type LoadState = "loading" | "ready" | { error: string };

type Props = {
  view: MapView;
  onNavigate: (view: MapView) => void;
  selectedCode: string | null;
  onSelect: (code: string) => void;
  weights: Weights;
  /** Approved citizen reports. */
  reports: PublicReports | null;
  /** While a visitor fills in a report, a click places the pin instead of opening an area. */
  reporting: boolean;
  onReport: () => void;
  pin: Pin | null;
  onPin: (pin: Pin) => void;
};

/** Popup content built from text nodes, so nothing in a report can become HTML. */
function reportPopup(report: PublicReport): HTMLElement {
  const box = document.createElement("div");
  const line = (tag: string, text: string, className = "") => {
    const el = document.createElement(tag);
    el.textContent = text;
    el.className = className;
    box.append(el);
  };
  line("strong", `${HAZARD_LABELS[report.hazard_type]?.en ?? "Report"}${report.status === "resolved" ? " (resolved)" : ""}`);
  line("p", report.public_summary, "whitespace-pre-line break-words");
  const date = new Date(report.created_at).toLocaleDateString("en-GB");
  line("p", `${report.area ?? "Nepal"}, reported ${date}`, "mt-1 text-xs text-gray-600");
  line("p", "Citizen report, not an official warning. Place shown to about 100 m.", "text-xs text-gray-600");
  return box;
}

/** Wards get a score from the current weights. Larger areas have none. */
function withScores(units: UnitCollection, weights: Weights) {
  return {
    ...units,
    features: units.features.map((f) => {
      const score = computeScore(f.properties, weights);
      return score === null ? f : { ...f, properties: { ...f.properties, risk_score: score } };
    }),
  };
}

export default function RiskMap({
  view, onNavigate, selectedCode, onSelect, weights, reports, reporting, onReport, pin, onPin,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const cacheRef = useRef(new Map<string, UnitCollection>());
  const onUnitClickRef = useRef<(unit: UnitProperties) => void>(() => {});
  const reportingRef = useRef(reporting);
  const onPinRef = useRef(onPin);
  const [mapReady, setMapReady] = useState(false);
  const [units, setUnits] = useState<UnitCollection>(EMPTY);
  const [load, setLoad] = useState<LoadState>("loading");
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const { level, one, many } = levelFor(view.path);

  // The map's click handler is created once, so it reads the latest callback from a ref.
  useEffect(() => {
    onUnitClickRef.current = (unit) => {
      if (load !== "ready") return; // the previous area is still on screen
      if (unit.admin_level === "ward") onSelect(unit.unit_code);
      else onNavigate({ path: [...view.path, { code: unit.unit_code, name: unit.name_en }] });
    };
  }, [load, onNavigate, onSelect, view]);

  useEffect(() => {
    reportingRef.current = reporting;
    onPinRef.current = onPin;
  }, [reporting, onPin]);

  useEffect(() => {
    if (!containerRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      center: [84.124, 28.3949],
      zoom: 6,
      style: {
        version: 8,
        sources: {
          osm: {
            type: "raster",
            tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
            tileSize: 256,
            attribution:
              '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap contributors</a>',
          },
        },
        layers: [
          {
            id: "osm",
            type: "raster",
            source: "osm",
            // A little extra contrast keeps street and place labels crisp under the risk colours.
            paint: { "raster-contrast": 0.2 },
          },
        ],
      },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl(), "bottom-left");

    const tooltip = new maplibregl.Popup({
      className: "unit-tooltip",
      closeButton: false,
      closeOnClick: false,
      offset: 12,
    });

    map.on("load", () => {
      map.addSource("parent", { type: "geojson", data: EMPTY });
      map.addSource("units", { type: "geojson", data: EMPTY });
      map.addSource("reports", { type: "geojson", data: EMPTY });

      map.addLayer({
        id: "units-fill",
        type: "fill",
        source: "units",
        paint: {
          // Lighter when zoomed in so the street and place labels underneath stay readable.
          "fill-opacity": [
            "interpolate", ["linear"], ["zoom"],
            7, ["case", ["==", ["get", "admin_level"], "ward"], 0.7, 0.25],
            12, ["case", ["==", ["get", "admin_level"], "ward"], 0.45, 0.2],
            15, ["case", ["==", ["get", "admin_level"], "ward"], 0.3, 0.15],
          ],
          // One neutral colour for areas without a score, so they never look like a risk rating.
          "fill-color": [
            "case",
            ["has", "risk_score"],
            [
              "interpolate",
              ["linear"],
              ["get", "risk_score"],
              0, "#2b83ba",
              25, "#abdda4",
              50, "#ffffbf",
              75, "#fdae61",
              100, "#d7191c",
            ],
            "#64748b",
          ],
        },
      });
      map.addLayer({
        id: "units-line",
        type: "line",
        source: "units",
        paint: {
          "line-color": "#334155",
          "line-width": ["case", ["==", ["get", "admin_level"], "ward"], 0.8, 1.5],
        },
      });
      // Outline of the open area, which also shows where a ward is missing from the data
      map.addLayer({
        id: "parent-line",
        type: "line",
        source: "parent",
        paint: { "line-color": "#1e293b", "line-width": 2.5 },
      });
      // Thick outline for the selected ward (the filter matches nothing at first)
      map.addLayer({
        id: "units-selected",
        type: "line",
        source: "units",
        filter: ["==", ["get", "unit_code"], ""],
        paint: { "line-color": "#111827", "line-width": 3 },
      });

      // Citizen reports, in a colour that is not on the hazard scale
      map.addLayer({
        id: "reports",
        type: "circle",
        source: "reports",
        paint: {
          "circle-radius": 7,
          "circle-color": ["case", ["==", ["get", "status"], "resolved"], "#6b7280", "#7c3aed"],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2,
        },
      });

      map.on("click", (e) => {
        if (reportingRef.current) {
          onPinRef.current({ lat: e.lngLat.lat, lon: e.lngLat.lng });
          return;
        }
        const report = map.queryRenderedFeatures(e.point, { layers: ["reports"] })[0];
        if (!report) return;
        tooltip.remove();
        new maplibregl.Popup({ offset: 10, maxWidth: "280px" })
          .setLngLat((report.geometry as GeoJSON.Point).coordinates as [number, number])
          .setDOMContent(reportPopup(report.properties as PublicReport))
          .addTo(map);
      });
      map.on("click", "units-fill", (e) => {
        const unit = e.features?.[0]?.properties;
        if (!unit || reportingRef.current) return;
        if (map.queryRenderedFeatures(e.point, { layers: ["reports"] }).length) return;
        tooltip.remove();
        onUnitClickRef.current(unit as UnitProperties);
      });
      map.on("mousemove", "units-fill", (e) => {
        const unit = e.features?.[0]?.properties;
        if (!unit) return;
        map.getCanvas().style.cursor = reportingRef.current ? "crosshair" : "pointer";
        tooltip.setLngLat(e.lngLat).setText(unit.name_en).addTo(map);
      });
      map.on("mouseleave", "units-fill", () => {
        map.getCanvas().style.cursor = "";
        tooltip.remove();
      });

      setMapReady(true);
    });

    return () => {
      setMapReady(false);
      mapRef.current = null;
      map.remove();
    };
  }, []);

  // Load the units of the open area, then zoom to them
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const ctrl = new AbortController();
    const cache = cacheRef.current;
    const parent = view.path.at(-1);
    const key = parent?.code ?? "";

    const show = (next: UnitCollection) => {
      const outline = [...cache.values()]
        .flatMap((c) => c.features)
        .filter((f) => f.properties.unit_code === parent?.code);
      (map.getSource("parent") as maplibregl.GeoJSONSource).setData({
        type: "FeatureCollection",
        features: outline,
      });
      setUnits(next);
      setLoad("ready");
      const bounds = view.focus ?? boundsOf(next);
      if (!bounds) return;
      // Leave room for the panels on the left, except on small screens
      const left = map.getContainer().clientWidth >= 1024 ? 340 : 40;
      map.fitBounds(bounds, {
        padding: { top: 40, right: 40, bottom: 40, left },
        duration: 1000,
      });
    };

    const cached = cache.get(key);
    if (cached) {
      show(cached);
      return;
    }

    setLoad("loading");
    fetchChildren(view.path, ctrl.signal)
      .then((next) => {
        if (ctrl.signal.aborted) return;
        cache.set(key, next);
        show(next);
      })
      .catch((e: Error) => {
        if (!ctrl.signal.aborted) setLoad({ error: e.message });
      });
    return () => ctrl.abort(); // a newer area replaces this one
  }, [view, mapReady, attempt]);

  useEffect(() => {
    if (load !== "loading") return;
    const id = setTimeout(() => setSlow(true), SLOW_LOAD_MS);
    return () => {
      clearTimeout(id);
      setSlow(false);
    };
  }, [load]);

  // Draw the units, and recolour the wards when a weight changes
  useEffect(() => {
    if (!mapReady) return;
    const source = mapRef.current?.getSource("units") as maplibregl.GeoJSONSource | undefined;
    source?.setData(withScores(units, weights));
  }, [units, weights, mapReady]);

  // Highlight whichever ward is selected
  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.setFilter("units-selected", [
      "==",
      ["get", "unit_code"],
      selectedCode ?? "",
    ]);
  }, [selectedCode, mapReady]);

  useEffect(() => {
    if (!mapReady || !reports) return;
    (mapRef.current?.getSource("reports") as maplibregl.GeoJSONSource).setData(reports);
  }, [reports, mapReady]);

  // Keep the area on screen in view while the form covers part of the map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !reporting) return;
    const shift = coveredHeight(map) / 2;
    if (shift === 0) return;
    map.panBy([0, shift]);
    return () => {
      if (mapRef.current === map) map.panBy([0, -shift]);
    };
  }, [reporting, mapReady]);

  // Show the pin of the report being written, and move close enough to check it
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !pin) return;
    const marker = new maplibregl.Marker({ color: "#7c3aed", draggable: true })
      .setLngLat([pin.lon, pin.lat])
      .addTo(map);
    marker.on("dragend", () => {
      const { lat, lng } = marker.getLngLat();
      onPinRef.current({ lat, lon: lng });
    });
    if (map.getZoom() < PIN_ZOOM || !map.getBounds().contains([pin.lon, pin.lat])) {
      map.easeTo({
        center: [pin.lon, pin.lat],
        zoom: Math.max(map.getZoom(), PIN_ZOOM),
        offset: [0, -coveredHeight(map) / 2],
      });
    }
    return () => {
      marker.remove();
    };
  }, [pin, mapReady]);

  const count = units.features.length;
  const reportCount = reports?.features.length ?? 0;

  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      {/* On a phone the report form needs the space, so that some map is left to click */}
      <div
        className={`absolute left-3 top-3 z-10 max-w-80 flex-col gap-2 rounded bg-white/90 p-3 text-sm text-black shadow ${reporting ? "hidden sm:flex" : "flex"}`}
      >
        <div className="font-semibold">Nepal Risk Portal</div>
        <div className="flex gap-2">
          {Object.entries(PRESETS).map(([label, preset]) => (
            <button
              key={label}
              onClick={() => onNavigate({ ...preset })}
              className="rounded bg-blue-600 px-2 py-1 text-white hover:bg-blue-700"
            >
              {label}
            </button>
          ))}
        </div>
        <Breadcrumb path={view.path} onNavigate={(path) => onNavigate({ path })} />
        <div role="status" className="text-xs text-gray-600">
          {load === "loading" &&
            (slow
              ? "Waking up the demo server. The first visit can take about a minute..."
              : `Loading ${many}...`)}
          {load === "ready" && reporting && "Click the map to place your pin."}
          {load === "ready" && !reporting && `${count} ${count === 1 ? one : many}. Click a ${one} to open it.`}
          {typeof load === "object" && (
            <>
              Could not load {many}: {load.error}.{" "}
              <button onClick={() => setAttempt((n) => n + 1)} className="text-blue-700 underline">
                Try again
              </button>
            </>
          )}
        </div>
        {!reporting && (
          <button
            onClick={onReport}
            className="rounded bg-violet-700 px-2 py-1 text-white hover:bg-violet-800"
          >
            Report a hazard / रिपोर्ट गर्नुहोस्
          </button>
        )}
        {reportCount > 0 && (
          <p className="text-xs text-gray-600">
            <span aria-hidden="true" className="mr-1 inline-block h-2.5 w-2.5 rounded-full bg-violet-700" />
            {reportCount} citizen {reportCount === 1 ? "report" : "reports"} from the last 30 days
          </p>
        )}
        <p className="rounded bg-amber-100 px-2 py-1 text-xs text-amber-900">
          Early demo, not an official risk assessment. Do not use it for safety decisions.
        </p>
        <p className="text-[11px] text-gray-500">
          {level === "ward"
            ? "Colours rank wards by modelled hazard, from published maps. Blue is lower, red is higher, grey has no data."
            : "Ward colours appear once you open a palika."}
        </p>
      </div>
    </div>
  );
}
