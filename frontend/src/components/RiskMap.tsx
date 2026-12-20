"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { API } from "@/lib/api";
import { computeScore, type Weights } from "@/lib/risk";


const PRESETS: Record<string, [number, number, number, number]> = {
  "All Nepal": [80.0, 26.3, 88.2, 30.5],
  "Kathmandu Valley": [85.2, 27.6, 85.5, 27.8],
};
type WardFeature = {
  type: "Feature";
  id?: string | number;
  geometry: GeoJSON.Geometry;
  properties: Record<string, unknown>;
};
type WardCollection = { type: "FeatureCollection"; features: WardFeature[] };

type Props = {
  selectedCode: string | null;
  onSelect: (code: string) => void;
  weights: Weights;
};

export default function RiskMap({ selectedCode, onSelect, weights }: Props) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const onSelectRef = useRef(onSelect);
    const weightsRef = useRef(weights);
  weightsRef.current = weights;
  // eslint-disable-next-line @typescript-eslint/no-explicit-any
  const baseDataRef = useRef<WardCollection | null>(null);
  const [status, setStatus] = useState("Loading map...");

  // Keep a ref to the latest callback (the map's click handler is created once).
  useEffect(() => {
    onSelectRef.current = onSelect;
  }, [onSelect]);

  useEffect(() => {
    if (!containerRef.current) return;
    let cancelled = false;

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
            attribution: "© OpenStreetMap contributors",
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

    map.on("load", async () => {
      try {
        // Simplified outlines (about 30 m) keep the nationwide ward layer small.
        const res = await fetch(`${API}/admin-units?level=ward&simplify=0.0003`);
        if (!res.ok) throw new Error(`API returned ${res.status}`);
        const wards = await res.json();
        if (cancelled) return;

        map.addSource("wards", { type: "geojson", data: wards });

        map.addLayer({
          id: "wards-fill",
          type: "fill",
          source: "wards",
          paint: {
            // Strong colours for the national view, lighter when zoomed in so the
            // street and place labels underneath stay readable.
            "fill-opacity": ["interpolate", ["linear"], ["zoom"], 7, 0.7, 12, 0.45, 15, 0.3],
            "fill-color": [
              "interpolate",
              ["linear"],
              ["coalesce", ["get", "flood_score"], 0],
              0, "#2b83ba",
              35, "#abdda4",
              50, "#ffffbf",
              65, "#fdae61",
              100, "#d7191c",
            ],
          },
        });
        map.addLayer({
          id: "wards-line",
          type: "line",
          source: "wards",
          paint: { "line-color": "#444", "line-width": 0.6 },
        });
        // Thick outline for the selected ward (the filter matches nothing at first)
        map.addLayer({
          id: "wards-selected",
          type: "line",
          source: "wards",
          filter: ["==", ["get", "unit_code"], ""],
          paint: { "line-color": "#111827", "line-width": 3 },
        });

        map.on("click", "wards-fill", (e) => {
          const code = e.features?.[0]?.properties?.unit_code;
          if (code) onSelectRef.current(code as string);
        });
        map.on("mouseenter", "wards-fill", () => (map.getCanvas().style.cursor = "pointer"));
        map.on("mouseleave", "wards-fill", () => (map.getCanvas().style.cursor = ""));

        setStatus(`${wards.features.length} wards loaded`);
      } catch (err) {
        setStatus(`Could not load wards: ${(err as Error).message}`);
      }
    });

    return () => {
      cancelled = true;
      map.remove();
    };
  }, []);

  // Highlight whichever ward is selected
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !map.getLayer("wards-selected")) return;
    map.setFilter("wards-selected", ["==", ["get", "unit_code"], selectedCode ?? ""]);
  }, [selectedCode]);

  const jumpTo = (bbox: [number, number, number, number]) => {
    mapRef.current?.fitBounds(
      [[bbox[0], bbox[1]], [bbox[2], bbox[3]]],
      { padding: 40, duration: 1200 }
    );
  };
      const applyWeights = (w: Weights) => {
    const map = mapRef.current;
    const base = baseDataRef.current;
    const source = map?.getSource("wards") as maplibregl.GeoJSONSource | undefined;
    if (!source || !base) return;

    const features = base.features.map((f) => {
      let ind: unknown = f.properties.indicator_breakdown;
      if (typeof ind === "string") ind = JSON.parse(ind);
      const score = computeScore((ind ?? null) as Record<string, number> | null, w);
      return { ...f, properties: { ...f.properties, risk_score: score } };
    });
    source.setData({ type: "FeatureCollection", features });
  };

  useEffect(() => {
    applyWeights(weights);
  }, [weights]);
  return (
    <div className="relative h-full w-full">
      <div ref={containerRef} className="h-full w-full" />
      <div className="absolute left-3 top-3 z-10 flex flex-col gap-2 rounded bg-white/90 p-3 text-sm text-black shadow">
        <div className="font-semibold">Nepal Risk Portal</div>
        <div className="flex gap-2">
          {Object.entries(PRESETS).map(([label, bbox]) => (
            <button
              key={label}
              onClick={() => jumpTo(bbox)}
              className="rounded bg-blue-600 px-2 py-1 text-white hover:bg-blue-700"
            >
              {label}
            </button>
          ))}
        </div>
        <div className="text-xs text-gray-600">{status}</div>
      </div>
    </div>
  );
}