"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { boundsOf, type MapView, type UnitCollection, type UnitProperties } from "@/lib/admin";
import { labelsFor } from "@/lib/labels";
import { HAZARD_LABELS, type Pin, type PublicReport, type PublicReports } from "@/lib/reports";
import { computeScore, NO_DATA_COLOUR, RAMP, type Weights } from "@/lib/risk";

/** Close enough to put a pin on the right street. */
const PIN_ZOOM = 14;

const EMPTY: UnitCollection = { type: "FeatureCollection", features: [] };

type Props = {
  /** null until the address of the page has been read */
  view: MapView | null;
  /** The units to draw. While the next area loads, these are still the previous ones. */
  units: UnitCollection;
  /** The areas beside the open one, drawn faintly so that you can step sideways. */
  around: UnitCollection;
  ready: boolean;
  onOpen: (unit: UnitProperties) => void;
  onOpenNeighbour: (unit: UnitProperties) => void;
  selectedCode: string | null;
  hovered: string | null;
  onHover: (code: string | null) => void;
  weights: Weights;
  /** Approved citizen reports. */
  reports: PublicReports | null;
  /** While a visitor fills in a report, a click places the pin instead of opening an area. */
  reporting: boolean;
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
  line("p", `${report.area ?? "Nepal"}, reported ${date}`, "mt-1.5 text-ink-soft");
  line("p", "Citizen report, not an official warning. Place shown to about 100 m.", "text-[13px] text-ink-soft");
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

const rampStops = RAMP.flatMap(([score, colour]) => [score, colour]);
const hover: maplibregl.ExpressionSpecification = ["boolean", ["feature-state", "hover"], false];
const isWard: maplibregl.ExpressionSpecification = ["==", ["get", "admin_level"], "ward"];

/** Hide the labels that would overlap a larger area's label. */
function thinLabels(markers: maplibregl.Marker[]) {
  const boxes = markers.map((m) => m.getElement().getBoundingClientRect());
  const kept: DOMRect[] = [];
  markers.forEach((m, i) => {
    const box = boxes[i];
    const clash = kept.some(
      (k) => box.left < k.right + 2 && box.right + 2 > k.left && box.top < k.bottom && box.bottom > k.top,
    );
    m.getElement().style.visibility = clash ? "hidden" : "visible";
    if (!clash) kept.push(box);
  });
}

export default function RiskMap({
  view, units, around, ready, onOpen, onOpenNeighbour, selectedCode, hovered, onHover, weights, reports, reporting, pin, onPin,
}: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [mapReady, setMapReady] = useState(false);

  // The map's handlers are created once, so they read the latest props from a ref.
  const latest = useRef({ ready, onOpen, onOpenNeighbour, onHover, reporting, onPin });
  useEffect(() => {
    latest.current = { ready, onOpen, onOpenNeighbour, onHover, reporting, onPin };
  });

  useEffect(() => {
    if (!containerRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      bounds: [80.05, 26.34, 88.21, 30.45],
      fitBoundsOptions: { padding: 32 },
      dragRotate: false,
      pitchWithRotate: false,
      attributionControl: { compact: false },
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
          { id: "ground", type: "background", paint: { "background-color": "#dce5e6" } },
          {
            id: "osm",
            type: "raster",
            source: "osm",
            // Nearly grey, so that only the hazard has colour. Streets appear once they help.
            paint: {
              "raster-saturation": -0.9,
              "raster-contrast": 0.1,
              "raster-opacity": ["interpolate", ["linear"], ["zoom"], 8.5, 0, 10.5, 0.85],
            },
          },
        ],
      },
    });
    mapRef.current = map;
    map.touchZoomRotate.disableRotation();
    map.addControl(new maplibregl.NavigationControl({ showCompass: false }), "top-right");

    const tooltip = new maplibregl.Popup({
      className: "unit-tooltip",
      closeButton: false,
      closeOnClick: false,
      offset: 14,
    });
    // A finger has no hover, so the tooltip would only flash before each tap.
    const canHover = window.matchMedia("(hover: hover)").matches;

    // Not "load", which also waits for the street tiles and would hold back the data.
    map.on("style.load", () => {
      map.addSource("around", { type: "geojson", data: EMPTY, promoteId: "unit_code" });
      map.addSource("units", { type: "geojson", data: EMPTY, promoteId: "unit_code" });
      map.addSource("reports", { type: "geojson", data: EMPTY });

      map.addLayer({
        id: "around-fill",
        type: "fill",
        source: "around",
        paint: {
          "fill-color": "#f4f8f8",
          "fill-opacity": ["interpolate", ["linear"], ["zoom"], 8, ["case", hover, 1, 0.65], 11, ["case", hover, 0.6, 0.15]],
        },
      });
      map.addLayer({
        id: "around-line",
        type: "line",
        source: "around",
        paint: { "line-color": "#8fa5aa", "line-width": 0.75 },
      });
      map.addLayer({
        id: "units-fill",
        type: "fill",
        source: "units",
        paint: {
          // Lighter when zoomed in so the street and place labels underneath stay readable.
          "fill-opacity": [
            "interpolate", ["linear"], ["zoom"],
            9, ["case", isWard, 0.9, 1],
            12, ["case", isWard, 0.72, 0.35],
            15, ["case", isWard, 0.4, 0.2],
          ],
          // Areas without a score stay out of the hazard colours, so they never look like a rating.
          "fill-color": [
            "case",
            ["has", "risk_score"],
            ["interpolate", ["linear"], ["get", "risk_score"], ...rampStops] as unknown as maplibregl.ExpressionSpecification,
            isWard, NO_DATA_COLOUR,
            hover, "#86a9b0",
            "#a8c3c8",
          ],
        },
      });
      map.addLayer({
        id: "units-line",
        type: "line",
        source: "units",
        layout: { "line-join": "round" },
        paint: { "line-color": "#ffffff", "line-width": ["case", isWard, 1, 1.5] },
      });
      // The ward or area under the pointer, or under it in the list
      map.addLayer({
        id: "units-hover",
        type: "line",
        source: "units",
        layout: { "line-join": "round" },
        paint: { "line-color": "#17333b", "line-width": 2, "line-opacity": ["case", hover, 1, 0] },
      });
      // Thick outline for the selected ward (the filter matches nothing at first)
      map.addLayer({
        id: "units-selected",
        type: "line",
        source: "units",
        filter: ["==", ["get", "unit_code"], ""],
        layout: { "line-join": "round" },
        paint: { "line-color": "#0f252b", "line-width": 3.5 },
      });

      // Citizen reports, in a colour that is not on the hazard scale
      map.addLayer({
        id: "reports",
        type: "circle",
        source: "reports",
        paint: {
          "circle-radius": 7,
          "circle-color": ["case", ["==", ["get", "status"], "resolved"], "#6f858b", "#0b6fa4"],
          "circle-stroke-color": "#ffffff",
          "circle-stroke-width": 2.5,
        },
      });

      map.on("click", (e) => {
        if (latest.current.reporting) {
          latest.current.onPin({ lat: e.lngLat.lat, lon: e.lngLat.lng });
          return;
        }
        // The topmost thing under the pointer wins: a report, then a unit, then a neighbour.
        const [hit] = map.queryRenderedFeatures(e.point, { layers: ["reports", "units-fill", "around-fill"] });
        if (!hit) return;
        tooltip.remove();
        if (hit.layer.id === "reports") {
          new maplibregl.Popup({ offset: 12, maxWidth: "280px" })
            .setLngLat((hit.geometry as GeoJSON.Point).coordinates as [number, number])
            .setDOMContent(reportPopup(hit.properties as PublicReport))
            .addTo(map);
        } else if (latest.current.ready) {
          // Otherwise the previous area is still on screen
          const open = hit.layer.id === "units-fill" ? latest.current.onOpen : latest.current.onOpenNeighbour;
          open(hit.properties as UnitProperties);
        }
      });

      if (canHover) {
        map.on("mousemove", (e) => {
          const [hit] = map.queryRenderedFeatures(e.point, { layers: ["reports", "units-fill", "around-fill"] });
          map.getCanvas().style.cursor = latest.current.reporting ? "crosshair" : hit ? "pointer" : "";
          const unit = hit && hit.layer.id !== "reports" ? (hit.properties as UnitProperties & { risk_score?: number }) : null;
          latest.current.onHover(unit?.unit_code ?? null);
          if (!unit) {
            tooltip.remove();
            return;
          }
          const score = unit.risk_score !== undefined ? `, ${Math.round(unit.risk_score)} out of 100` : "";
          tooltip.setLngLat(e.lngLat).setText(unit.name_en + score).addTo(map);
        });
        map.on("mouseout", () => {
          latest.current.onHover(null);
          tooltip.remove();
        });
      }

      setMapReady(true);
    });

    return () => {
      setMapReady(false);
      mapRef.current = null;
      map.remove();
    };
  }, []);

  // Draw the units, and recolour the wards when the hazard mix changes
  useEffect(() => {
    if (!mapReady) return;
    const source = mapRef.current?.getSource("units") as maplibregl.GeoJSONSource | undefined;
    source?.setData(withScores(units, weights));
  }, [units, weights, mapReady]);

  // The neighbours, without the open area itself
  const openCode = view?.path.at(-1)?.code;
  useEffect(() => {
    if (!mapReady) return;
    const features = around.features.filter((f) => f.properties.unit_code !== openCode);
    (mapRef.current?.getSource("around") as maplibregl.GeoJSONSource).setData({ ...around, features });
  }, [around, openCode, mapReady]);

  // Names or ward numbers on the map
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    const markers = labelsFor(units).map(({ text, at }) => {
      const element = document.createElement("div");
      element.className = "map-label";
      element.setAttribute("aria-hidden", "true"); // the list beside the map has the same names
      const span = document.createElement("span");
      span.textContent = text;
      element.append(span);
      return new maplibregl.Marker({ element }).setLngLat(at).addTo(map);
    });
    const thin = () => thinLabels(markers);
    thin();
    map.on("moveend", thin);
    return () => {
      map.off("moveend", thin);
      markers.forEach((m) => m.remove());
    };
  }, [units, mapReady]);

  // Zoom to the open area once its units are here
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !ready || !view) return;
    const bounds = view.focus ?? boundsOf(units);
    if (!bounds) return;
    const wide = map.getContainer().clientWidth >= 640;
    const side = wide ? 56 : 20;
    // The colour key covers the lower edge of a ward map
    const bottom = view.path.length >= 3 ? (wide ? 110 : 156) : side;
    map.fitBounds(bounds, { padding: { top: wide ? side : 48, right: side, bottom, left: side }, duration: 900 });
    // Opening a ward keeps the same path, and so keeps the map where the visitor left it.
  }, [view?.path, view?.focus, units, ready, mapReady]); // eslint-disable-line react-hooks/exhaustive-deps

  // Highlight whichever unit is under the pointer, here or in the list
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !hovered) return;
    const targets = ["units", "around"].map((source) => ({ source, id: hovered }));
    targets.forEach((t) => map.setFeatureState(t, { hover: true }));
    return () => {
      if (mapRef.current === map) targets.forEach((t) => map.setFeatureState(t, { hover: false }));
    };
  }, [hovered, mapReady]);

  // Highlight whichever ward is selected
  useEffect(() => {
    if (!mapReady) return;
    mapRef.current?.setFilter("units-selected", ["==", ["get", "unit_code"], selectedCode ?? ""]);
  }, [selectedCode, mapReady]);

  useEffect(() => {
    if (!mapReady || !reports) return;
    (mapRef.current?.getSource("reports") as maplibregl.GeoJSONSource).setData(reports);
  }, [reports, mapReady]);

  // Show the pin of the report being written, and move close enough to check it
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !pin) return;
    const marker = new maplibregl.Marker({ color: "#0b6fa4", draggable: true })
      .setLngLat([pin.lon, pin.lat])
      .addTo(map);
    marker.on("dragend", () => {
      const { lat, lng } = marker.getLngLat();
      latest.current.onPin({ lat, lon: lng });
    });
    if (map.getZoom() < PIN_ZOOM || !map.getBounds().contains([pin.lon, pin.lat])) {
      map.easeTo({ center: [pin.lon, pin.lat], zoom: Math.max(map.getZoom(), PIN_ZOOM) });
    }
    return () => {
      marker.remove();
    };
  }, [pin, mapReady]);

  const reportCount = reports?.features.length ?? 0;

  return (
    <div className="h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      {reporting ? (
        <p className="pointer-events-none absolute left-3 top-3 z-10 rounded-md bg-ink-deep px-3 py-2 text-sm text-white">
          {pin ? "Drag the pin to correct it" : "Click the map to place your pin"}
        </p>
      ) : (
        reportCount > 0 && (
          <p className="pointer-events-none absolute left-3 top-3 z-10 flex items-center gap-2 rounded-md bg-white px-3 py-1.5 text-sm shadow-[0_1px_4px_rgb(15_37_43/0.25)]">
            <span aria-hidden="true" className="h-3 w-3 rounded-full bg-water" />
            {reportCount} citizen {reportCount === 1 ? "report" : "reports"}
            <span className="-ml-1 hidden sm:inline">in the last 30 days</span>
          </p>
        )
      )}
    </div>
  );
}
