export const HAZARDS = [
  { key: "flood", label: "Flood" },
  { key: "landslide", label: "Landslide" },
  { key: "earthquake", label: "Earthquake" },
] as const;

export type Weights = Record<(typeof HAZARDS)[number]["key"], number>;

export const DEFAULT_WEIGHTS: Weights = { flood: 50, landslide: 50, earthquake: 50 };

/** The modelled values behind the scores. See docs/data-sources.md. */
export type HazardValues = {
  method?: string;
  flood_area_pct?: number | null;
  landslide_susceptibility?: number | null;
  earthquake_pga_g?: number | null;
};

export type HazardScores = {
  flood_score: number | null;
  landslide_score: number | null;
  earthquake_score: number | null;
  indicator_breakdown: HazardValues | null;
};

/** Weighted average of the hazard scores (0 to 100). Hazards without data are left out. */
export function computeScore(scores: HazardScores | null, weights: Weights): number | null {
  // Only profiles that name their method hold modelled data; older ones were made up.
  if (!scores?.indicator_breakdown?.method) return null;
  let sum = 0;
  let total = 0;
  for (const { key } of HAZARDS) {
    const score = scores[`${key}_score`];
    if (score === null) continue;
    sum += score * weights[key];
    total += weights[key];
  }
  if (total === 0) return null; // no data, or all sliders at zero
  return Math.round((sum / total) * 10) / 10;
}

export type HazardKey = (typeof HAZARDS)[number]["key"];
/** Which hazards colour the wards: one of them, or all three in the visitor's own mix. */
export type HazardMode = HazardKey | "all";

export function weightsFor(mode: HazardMode, mix: Weights): Weights {
  if (mode === "all") return mix;
  return { flood: 0, landslide: 0, earthquake: 0, [mode]: 100 };
}

/**
 * Hazard colours, from low to high. They run from light to dark in one direction, so
 * they survive colour blindness, and no end of the scale looks like an all-clear.
 */
export const RAMP = [
  [0, "#f3e7be"],
  [25, "#efc15c"],
  [50, "#e0813a"],
  [75, "#b8373a"],
  [100, "#651a33"],
] as const;

export const NO_DATA_COLOUR = "#b9c6c9";

export function scoreColour(score: number | null): string {
  if (score === null) return NO_DATA_COLOUR;
  const i = Math.min(Math.floor(score / 25), RAMP.length - 2);
  const mix = Math.round(((score - RAMP[i][0]) / 25) * 100);
  return `color-mix(in srgb, ${RAMP[i + 1][1]} ${mix}%, ${RAMP[i][1]})`;
}

/** How a ward compares with the rest of Nepal. A comparison, not an official rating. */
export function rankLabel(score: number | null): string {
  if (score === null) return "No data";
  if (score >= 75) return "Much higher than most wards";
  if (score >= 50) return "Higher than most wards";
  if (score >= 25) return "Lower than most wards";
  return "Much lower than most wards";
}
