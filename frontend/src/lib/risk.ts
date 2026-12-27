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
