export const INDICATORS = [
  { key: "rainfall", label: "Rainfall" },
  { key: "river_proximity", label: "River proximity" },
  { key: "slope", label: "Slope" },
  { key: "elevation", label: "Elevation" },
  { key: "land_cover", label: "Land cover" },
  { key: "soil", label: "Soil" },
] as const;

export type Weights = Record<(typeof INDICATORS)[number]["key"], number>;

// Same defaults as the backend seed script (as percentages)
export const DEFAULT_WEIGHTS: Weights = {
  rainfall: 25,
  river_proximity: 25,
  slope: 15,
  elevation: 10,
  land_cover: 15,
  soil: 10,
};

/** Weighted average of 0..1 indicators, scaled to 0..100. */
export function computeScore(
  indicators: Record<string, number> | null,
  weights: Weights
): number | null {
  if (!indicators) return null;
  let sum = 0;
  let total = 0;
  for (const { key } of INDICATORS) {
    const w = weights[key];
    sum += (indicators[key] ?? 0) * w;
    total += w;
  }
  if (total === 0) return null; // all sliders at zero: no meaningful score
  return Math.round((sum / total) * 1000) / 10; // one decimal place
}