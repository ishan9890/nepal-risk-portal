import type maplibregl from "maplibre-gl";
import { getJSON } from "./api";
import type { HazardScores } from "./risk";

export type AdminLevel = "province" | "district" | "municipality" | "ward";
export type Bounds = [number, number, number, number];

/** One step of the breadcrumb below "Nepal". */
export type Crumb = { code: string; name: string; name_ne?: string | null };

/** The area on screen. An empty path is the whole country. */
export type MapView = {
  path: Crumb[];
  /** Zoom here instead of to the whole area. */
  focus?: Bounds;
};

export type UnitProperties = HazardScores & {
  unit_code: string;
  name_en: string;
  name_ne: string | null;
  admin_level: AdminLevel;
  parent_code: string | null;
};
export type UnitCollection = GeoJSON.FeatureCollection<
  GeoJSON.MultiPolygon,
  UnitProperties
>;

type LevelInfo = {
  level: AdminLevel;
  one: string;
  many: string;
  /** Outline tolerance in degrees (0.0001 is about 10 m): finer for smaller areas. */
  simplify: number;
};

// Indexed by breadcrumb depth: Nepal shows provinces, a province its districts...
const LEVELS: LevelInfo[] = [
  { level: "province", one: "province", many: "provinces", simplify: 0.002 },
  { level: "district", one: "district", many: "districts", simplify: 0.001 },
  { level: "municipality", one: "palika", many: "palikas", simplify: 0.0003 },
  { level: "ward", one: "ward", many: "wards", simplify: 0.0001 },
];

/** The level of the units drawn for a path. */
export function levelFor(path: Crumb[]): LevelInfo {
  return LEVELS[Math.min(path.length, LEVELS.length - 1)];
}

/** Load the units directly inside the last area of the path. */
export function fetchChildren(path: Crumb[], signal?: AbortSignal): Promise<UnitCollection> {
  const { level, simplify } = levelFor(path);
  const params = new URLSearchParams({ level, simplify: String(simplify) });
  const parent = path.at(-1);
  if (parent) params.set("parent_code", parent.code);
  return getJSON<UnitCollection>(`/admin-units?${params}`, signal);
}

export function boundsOf(units: UnitCollection): maplibregl.LngLatBoundsLike | null {
  let [west, south, east, north] = [Infinity, Infinity, -Infinity, -Infinity];
  for (const { geometry } of units.features) {
    for (const [outerRing] of geometry.coordinates) {
      for (const [lon, lat] of outerRing) {
        west = Math.min(west, lon);
        south = Math.min(south, lat);
        east = Math.max(east, lon);
        north = Math.max(north, lat);
      }
    }
  }
  return west <= east ? [west, south, east, north] : null;
}
