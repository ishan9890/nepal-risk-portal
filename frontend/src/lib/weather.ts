export type Weather = {
  rain_24h_mm: number;
  rain_48h_mm: number;
  rain_72h_mm: number;
  alert_level: "low" | "moderate" | "high" | "extreme";
};

/** Same illustrative thresholds as classify_rainfall in the backend. */
function classifyRainfall(mm48h: number): Weather["alert_level"] {
  if (mm48h >= 200) return "extreme";
  if (mm48h >= 100) return "high";
  if (mm48h >= 50) return "moderate";
  return "low";
}

/**
 * Load the forecast straight from Open-Meteo. Its free limits are counted per
 * address, and the API's host shares its address with other apps, so requests
 * from the server can be refused.
 */
export async function fetchRainfall(
  { lat, lon }: { lat: number; lon: number },
  signal?: AbortSignal
): Promise<Weather> {
  const params = new URLSearchParams({
    latitude: String(lat),
    longitude: String(lon),
    hourly: "precipitation",
    forecast_days: "3",
    timezone: "Asia/Kathmandu",
  });
  const res = await fetch(`https://api.open-meteo.com/v1/forecast?${params}`, { signal });
  if (!res.ok) throw new Error(`Open-Meteo returned ${res.status}`);
  const hourly: (number | null)[] = (await res.json()).hourly.precipitation;
  const total = (hours: number) =>
    Math.round(hourly.slice(0, hours).reduce<number>((sum, mm) => sum + (mm ?? 0), 0) * 10) / 10;
  return {
    rain_24h_mm: total(24),
    rain_48h_mm: total(48),
    rain_72h_mm: total(72),
    alert_level: classifyRainfall(total(48)),
  };
}
