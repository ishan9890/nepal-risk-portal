import { API, ApiError, getJSON } from "./api";

export const HAZARD_LABELS = {
  flood: { en: "Flood", ne: "बाढी" },
  landslide: { en: "Landslide", ne: "पहिरो" },
  earthquake: { en: "Earthquake damage", ne: "भूकम्प क्षति" },
  fire: { en: "Fire", ne: "आगलागी" },
  storm: { en: "Storm or lightning", ne: "हावाहुरी वा चट्याङ" },
  road_blocked: { en: "Blocked road", ne: "अवरुद्ध सडक" },
  other: { en: "Something else", ne: "अन्य" },
} as const;

export type ReportHazard = keyof typeof HAZARD_LABELS;
export const REPORT_HAZARDS = Object.keys(HAZARD_LABELS) as ReportHazard[];

export type Pin = { lat: number; lon: number };

export type PublicReport = {
  id: string;
  hazard_type: ReportHazard;
  public_summary: string;
  status: "verified" | "resolved";
  created_at: string;
  unit_code: string | null;
  area: string | null;
};
export type PublicReports = GeoJSON.FeatureCollection<GeoJSON.Point, PublicReport>;

export const fetchPublicReports = (signal?: AbortSignal) => getJSON<PublicReports>("/reports", signal);

export type ReportStatus = "pending" | "verified" | "resolved" | "rejected";

export type AdminReport = {
  id: string;
  hazard_type: ReportHazard;
  description: string;
  public_summary: string | null;
  status: ReportStatus;
  created_at: string;
  unit_code: string | null;
  area: string | null;
  lat: number;
  lon: number;
  ai_hazard_category: ReportHazard | null;
  ai_severity: string | null;
  ai_confidence: number | null;
  ai_reasoning: string | null;
  similar_reports: number;
};

export type AdminReports = {
  reports: AdminReport[];
  counts: Partial<Record<ReportStatus, number>>;
  ai_triage: boolean;
};

/** Send JSON and keep the API's own explanation when it refuses. */
export async function request<T>(
  method: "GET" | "POST" | "PATCH" | "DELETE",
  path: string,
  { body, token, signal }: { body?: unknown; token?: string; signal?: AbortSignal } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (body !== undefined) headers["Content-Type"] = "application/json";
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${API}${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    signal,
  });
  if (!res.ok) {
    const detail = await res.json().then((b) => b.detail, () => null);
    throw new ApiError(res.status, typeof detail === "string" ? detail : `The server answered ${res.status}`);
  }
  return (res.status === 204 ? undefined : await res.json()) as T;
}
