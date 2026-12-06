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

export type BriefAction = { priority: number; action: string; rationale: string };
export type BriefCitation = { source_title: string; section_ref: string | null };

export type WardBrief = {
  unit_code: string;
  role: "resident" | "ward_official";
  language: "en" | "ne" | "bilingual";
  risk_summary: string;
  immediate_actions: BriefAction[];
  nearest_safe_zones_or_protocols: string[];
  citations: BriefCitation[];
  data_gaps: string[];
  disclaimer: string;
};

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export async function postJSON<T>(path: string, body: unknown, signal?: AbortSignal): Promise<T> {
  const res = await fetch(`${API}${path}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  if (!res.ok) throw new ApiError(res.status, `API returned ${res.status}`);
  return (await res.json()) as T;
}