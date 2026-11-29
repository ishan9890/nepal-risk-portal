export const API = process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:8000/api/v1";

export type Incident = {
  external_id: string;
  hazard_type: string;
  title: string;
  incident_date: string;
  deaths: number;
  injured: number;
  families_affected: number;
  estimated_loss_npr: number;
};

export type WardDetail = {
  unit: {
    unit_code: string;
    name_en: string;
    name_ne: string | null;
    admin_level: string;
    parent_code: string | null;
    population: number | null;
  };
  risk: {
    flood_score: number | null;
    landslide_score: number | null;
    earthquake_score: number | null;
    river_distance_m: number | null;
    mean_slope_deg: number | null;
    impervious_surface_pct: number | null;
    indicator_breakdown: Record<string, number> | null;
  } | null;
  incident_summary: {
    incidents: number;
    deaths: number;
    injured: number;
    families_affected: number;
    estimated_loss_npr: number;
  };
  recent_incidents: Incident[];
};

export type Weather = {
  rain_24h_mm: number;
  rain_48h_mm: number;
  rain_72h_mm: number;
  alert_level: "low" | "moderate" | "high" | "extreme";
  cached: boolean;
};

export async function getJSON<T>(path: string, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API}${path}`, { signal });
  if (!res.ok) throw new Error(`API returned ${res.status}`);
  return (await res.json()) as T;
}