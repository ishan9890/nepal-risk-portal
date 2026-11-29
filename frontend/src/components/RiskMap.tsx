"use client";

import { useEffect, useRef, useState } from "react";
import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";

const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";

const PRESETS: Record<string, [number, number, number, number]> = {
  "All Nepal": [80.0, 26.3, 88.2, 30.5],
  "Kathmandu Valley": [85.2, 27.6, 85.5, 27.8],
};

export default function RiskMap() {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<maplibregl.Map | null>(null);
  const [status, setStatus] = useState("Loading map...");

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
        layers: [{ id: "osm", type: "raster", source: "osm" }],
      },
    });
    mapRef.current = map;
    map.addControl(new maplibregl.NavigationControl(), "top-right");

    map.on("load", async () => {
      try {
        const res = await fetch(`${API}/admin-units?level=ward`);
        if (!res.ok) throw new Error(`API returned ${res.status}`);
        const wards = await res.json();
        if (cancelled) return;

        map.addSource("wards", { type: "geojson", data: wards });

        map.addLayer({
          id: "wards-fill",
          type: "fill",
          source: "wards",
          paint: {
            "fill-opacity": 0.6,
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

        map.on("click", "wards-fill", (e) => {
          const props = e.features?.[0]?.properties;
          if (!props) return;
          const box = document.createElement("div");
          const title = document.createElement("strong");
          title.textContent = `${props.name_en} / ${props.name_ne}`;
          const info = document.createElement("div");
          info.textContent = `Flood risk: ${props.flood_score} | Population: ${props.population}`;
          box.append(title, info);
          new maplibregl.Popup().setLngLat(e.lngLat).setDOMContent(box).addTo(map);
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

  const jumpTo = (bbox: [number, number, number, number]) => {
    mapRef.current?.fitBounds(
      [[bbox[0], bbox[1]], [bbox[2], bbox[3]]],
      { padding: 40, duration: 1200 }
    );
  };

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