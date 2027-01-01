import type { UnitCollection, UnitProperties } from "./admin";
import { shortName, wardNumber } from "./place";

type Ring = GeoJSON.Position[];

/** Signed area and centre of a ring, by the shoelace formula. */
function measure(ring: Ring) {
  let [area, x, y] = [0, 0, 0];
  const [ox, oy] = ring[0]; // relative to the first point, which keeps the numbers precise
  for (let i = 1; i < ring.length; i++) {
    const [ax, ay] = [ring[i - 1][0] - ox, ring[i - 1][1] - oy];
    const [bx, by] = [ring[i][0] - ox, ring[i][1] - oy];
    const cross = ax * by - bx * ay;
    area += cross / 2;
    x += ((ax + bx) * cross) / 6;
    y += ((ay + by) * cross) / 6;
  }
  return area === 0 ? { area: 0, x: ox, y: oy } : { area: Math.abs(area), x: ox + x / area, y: oy + y / area };
}

/** The middle of the widest stretch of the shape along a latitude, which is always inside it. */
function insideAt(ring: Ring, lat: number): number | null {
  const crossings: number[] = [];
  for (let i = 1; i < ring.length; i++) {
    const [[ax, ay], [bx, by]] = [ring[i - 1], ring[i]];
    if (ay > lat !== by > lat) crossings.push(ax + ((lat - ay) / (by - ay)) * (bx - ax));
  }
  crossings.sort((a, b) => a - b);
  let best: number | null = null;
  let width = 0;
  for (let i = 1; i < crossings.length; i += 2) {
    if (crossings[i] - crossings[i - 1] > width) {
      width = crossings[i] - crossings[i - 1];
      best = (crossings[i] + crossings[i - 1]) / 2;
    }
  }
  return best;
}

export type MapLabel = { code: string; text: string; at: [number, number] };

/** One label inside each unit, largest units first. */
export function labelsFor(units: UnitCollection): MapLabel[] {
  return units.features
    .map(({ geometry, properties }) => {
      const parts = geometry.coordinates.map(([outer]) => ({ outer, ...measure(outer) }));
      const main = parts.reduce((a, b) => (b.area > a.area ? b : a));
      return { properties, area: main.area, at: [insideAt(main.outer, main.y) ?? main.x, main.y] as [number, number] };
    })
    .sort((a, b) => b.area - a.area)
    .map(({ properties, at }) => ({ code: properties.unit_code, text: labelText(properties), at }));
}

const labelText = (unit: UnitProperties) =>
  unit.admin_level === "ward" ? String(wardNumber(unit.unit_code)) : shortName(unit.name_en);
