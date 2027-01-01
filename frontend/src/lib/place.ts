import { getJSON, type WardDetail } from "./api";
import type { Crumb, MapView, UnitProperties } from "./admin";

/** What is open: an area of the map, and perhaps one of its wards. */
export type Place = MapView & { ward: string | null };

export const NEPAL: Place = { path: [], ward: null };

// The valley spans three districts of Bagmati, so it is a view rather than a unit.
const VALLEY_KEY = "kathmandu-valley";
export const KATHMANDU_VALLEY: Place = {
  path: [{ code: "NP03", name: "Bagmati", name_ne: "बागमती" }],
  focus: [85.18, 27.54, 85.56, 27.82],
  ward: null,
};

/** NP0327101-04 lies in NP0327101, which lies in NP0327, which lies in NP03. */
function pathCodes(code: string): string[] {
  const area = code.split("-")[0];
  return [4, 6, 9].filter((n) => n <= area.length).map((n) => area.slice(0, n));
}

/** The address of a place, so it can be bookmarked, shared and reached with the back button. */
export function placeUrl(place: Place): string {
  const code = place.focus ? VALLEY_KEY : (place.ward ?? place.path.at(-1)?.code);
  return code ? `?place=${encodeURIComponent(code)}` : window.location.pathname;
}

export const placeKeyFromUrl = () => new URLSearchParams(window.location.search).get("place");

/** The districts of the valley, by code. */
export const VALLEY_DISTRICTS = ["NP0325", "NP0326", "NP0327"];

const names = new Map<string, Crumb>();

export function rememberNames(units: UnitProperties[]) {
  for (const u of units) names.set(u.unit_code, { code: u.unit_code, name: u.name_en, name_ne: u.name_ne });
}

async function crumbFor(code: string, signal?: AbortSignal): Promise<Crumb> {
  const known = names.get(code);
  if (known) return known;
  const { unit } = await getJSON<WardDetail>(`/admin-units/${encodeURIComponent(code)}`, signal);
  const crumb = { code, name: unit.name_en, name_ne: unit.name_ne };
  names.set(code, crumb);
  return crumb;
}

/** Turn a unit code into a place, loading the names of the areas above it where needed. */
export async function resolvePlace(key: string | null, signal?: AbortSignal): Promise<Place> {
  if (!key) return NEPAL;
  if (key === VALLEY_KEY) return KATHMANDU_VALLEY;
  const path = await Promise.all(pathCodes(key).map((code) => crumbFor(code, signal)));
  return { path, ward: key.includes("-") ? key : null };
}

/** The code of the smallest area that contains a point. */
export const locate = (lat: number, lon: number) =>
  getJSON<{ unit_code: string }>(`/admin-units/locate?lat=${lat}&lon=${lon}`).then((u) => u.unit_code);

/** "Kathmandu Metropolitan City" is "Kathmandu" where space is short. */
export const shortName = (name: string) =>
  name.replace(/ (Sub-Metropolitan City|Metropolitan City|Rural Municipality|Municipality)$/, "");

export const wardNumber = (code: string) => Number(code.split("-")[1]);

export const nepaliNumber = (n: number) => String(n).replace(/\d/g, (d) => "०१२३४५६७८९"[Number(d)]);
