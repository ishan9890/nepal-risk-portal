"use client";

import { useEffect, useState } from "react";
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { getJSON, type WardDetail } from "@/lib/api";
import { computeScore, type Weights } from "@/lib/risk";
import { fetchRainfall, type Weather } from "@/lib/weather";
import BriefPanel from "./BriefPanel";

const npr = new Intl.NumberFormat("en-IN");

/** How the ward compares with the rest of Nepal. A rank, not an official rating. */
function riskLevel(score: number | null) {
  if (score === null) return { label: "No data", cls: "bg-gray-200 text-gray-800" };
  if (score >= 75) return { label: "Much higher than most", cls: "bg-red-600 text-white" };
  if (score >= 50) return { label: "Higher than most", cls: "bg-orange-500 text-white" };
  if (score >= 25) return { label: "Lower than most", cls: "bg-yellow-300 text-gray-900" };
  return { label: "Much lower than most", cls: "bg-green-600 text-white" };
}

const ALERT_CLASSES: Record<string, string> = {
  low: "bg-green-100 text-green-900",
  moderate: "bg-yellow-100 text-yellow-900",
  high: "bg-orange-100 text-orange-900",
  extreme: "bg-red-100 text-red-900",
};

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <div className="rounded bg-gray-100 p-2">
      <div className="text-xs text-gray-600">{label}</div>
      <div className="text-sm font-semibold text-gray-900">{value}</div>
    </div>
  );
}

/** One hazard: its rank among all wards, and the modelled value behind it. */
function Hazard({ label, score, detail }: { label: string; score: number | null; detail: string | null }) {
  return (
    <div className="rounded bg-gray-100 p-2">
      <div className="flex justify-between text-sm">
        <span className="font-semibold text-gray-900">{label}</span>
        <span className="tabular-nums text-gray-700">{score !== null ? `${score} / 100` : "no data"}</span>
      </div>
      {detail && <div className="mt-1 text-xs text-gray-600">{detail}</div>}
    </div>
  );
}

function SourceLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="underline">
      {children}
    </a>
  );
}

type Props = { code: string | null; onClose: () => void; weights: Weights };

export default function WardDrawer({ code, onClose, weights }: Props) {
  const [detail, setDetail] = useState<WardDetail | null>(null);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [weatherFailed, setWeatherFailed] = useState(false);

  useEffect(() => {
    if (!code) return;
    const ctrl = new AbortController();
    setDetail(null);
    setWeather(null);
    setError(null);
    setWeatherFailed(false);

    const enc = encodeURIComponent(code);

    // The database answer shows immediately, without waiting for the slower
    // external weather service, whose failure only affects the rainfall section.
    getJSON<WardDetail>(`/admin-units/${enc}`, ctrl.signal)
      .then((ward) => {
        setDetail(ward);
        fetchRainfall(ward.center, ctrl.signal)
          .then(setWeather)
          .catch((e) => {
            if (e.name !== "AbortError") setWeatherFailed(true);
          });
      })
      .catch((e) => {
        if (e.name !== "AbortError") setError(e.message);
      });

    return () => ctrl.abort(); // cancel anything still in flight when the ward changes
  }, [code]);

  if (!code) return null;

  const score = computeScore(detail?.risk ?? null, weights);
  const level = riskLevel(score);
  const values = detail?.risk?.indicator_breakdown;

  // Group incidents by year for the chart
  const byYear = new Map<number, number>();
  for (const i of detail?.recent_incidents ?? []) {
    const y = new Date(i.incident_date).getFullYear();
    byYear.set(y, (byYear.get(y) ?? 0) + 1);
  }
  const chartData = [...byYear.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([year, incidents]) => ({ year: String(year), incidents }));

  return (
    <aside className="absolute right-0 top-0 z-20 h-full w-full overflow-y-auto bg-white p-4 text-gray-900 shadow-2xl sm:w-96">
      <button
        onClick={onClose}
        aria-label="Close panel"
        className="absolute right-3 top-3 rounded px-2 py-1 text-xl text-gray-600 hover:bg-gray-100"
      >
        ×
      </button>

      {error && (
        <p className="mt-8 rounded bg-red-50 p-3 text-sm text-red-800">
          Could not load this ward: {error}
        </p>
      )}

      {!detail && !error && <p className="mt-8 text-sm text-gray-600">Loading ward details...</p>}

      {detail && (
        <div className="space-y-5 pr-6">
          {/* Header */}
          <header>
            <h2 className="text-lg font-bold">{detail.unit.name_en}</h2>
            <p className="text-base text-gray-700">{detail.unit.name_ne}</p>
            <p className="mt-1 text-xs text-gray-600">
              Population:{" "}
              {detail.unit.population !== null ? `${npr.format(detail.unit.population)} (2021 census)` : "unknown"}
            </p>
            <div className="mt-2 flex items-center gap-2">
              <span className={`rounded px-2 py-1 text-xs font-semibold ${level.cls}`}>
                Hazard: {level.label}
              </span>
              <span className="text-sm text-gray-700">{score !== null ? score.toFixed(1) : "-"} / 100</span>
            </div>
            <p className="mt-2 rounded bg-amber-50 p-2 text-xs text-amber-900">
              This compares modelled hazard between wards. It is not an official risk rating, and a low
              score does not mean the ward is safe.
            </p>
          </header>

          {/* Rainfall */}
          <section>
            <h3 className="mb-2 text-sm font-semibold">Rainfall forecast</h3>
            {weather ? (
              <div>
                <div className="grid grid-cols-3 gap-2">
                  <Stat label="24 h" value={`${weather.rain_24h_mm} mm`} />
                  <Stat label="48 h" value={`${weather.rain_48h_mm} mm`} />
                  <Stat label="72 h" value={`${weather.rain_72h_mm} mm`} />
                </div>
                <p className={`mt-2 rounded px-2 py-1 text-xs font-medium ${ALERT_CLASSES[weather.alert_level]}`}>
                  Rainfall level: {weather.alert_level}
                </p>
                <p className="mt-1 text-xs text-gray-500">
                  Forecast from Open-Meteo. The levels are illustrative, not official warnings.
                </p>
              </div>
            ) : weatherFailed ? (
              <p className="text-sm text-gray-600">Rainfall forecast is unavailable right now.</p>
            ) : (
              <p className="text-sm text-gray-600">Loading forecast...</p>
            )}
          </section>
          <BriefPanel key={detail.unit.unit_code} code={detail.unit.unit_code} />

          {/* Hazards */}
          {detail.risk && values?.method && (
            <section>
              <h3 className="mb-2 text-sm font-semibold">Modelled hazards</h3>
              <div className="space-y-2">
                <Hazard
                  label="Flood"
                  score={detail.risk.flood_score}
                  detail={
                    values.flood_area_pct != null
                      ? `${values.flood_area_pct}% of the land is under water in a modelled 1-in-100-year river flood`
                      : null
                  }
                />
                <Hazard
                  label="Landslide"
                  score={detail.risk.landslide_score}
                  detail={
                    values.landslide_susceptibility === 0
                      ? "The landslide map is empty here, as it is for most flat land"
                      : values.landslide_susceptibility != null
                        ? `Average susceptibility to rain-triggered landslides: ${values.landslide_susceptibility} (0 to 1)`
                        : null
                  }
                />
                <Hazard
                  label="Earthquake"
                  score={detail.risk.earthquake_score}
                  detail={
                    values.earthquake_pga_g != null
                      ? `Shaking of ${values.earthquake_pga_g} g has a 10% chance of being exceeded in 50 years`
                      : null
                  }
                />
              </div>
              <p className="mt-2 text-xs text-gray-500">
                A score of 80 means higher than 80% of Nepal&apos;s wards. The flood model covers
                rivers, not flooding from heavy rain alone, and the earthquake grid (about 2.8 km) is coarser
                than many wards.
              </p>
              <p className="mt-1 text-xs text-gray-500">
                Sources:{" "}
                <SourceLink href="https://zenodo.org/records/19053959">METEOR/Fathom</SourceLink> (ODbL),{" "}
                <SourceLink href="https://zenodo.org/records/8307964">Kincey et al.</SourceLink> (CC BY 4.0),{" "}
                <SourceLink href="https://zenodo.org/records/19002227">METEOR/GEM</SourceLink> (CC BY-NC-SA 4.0).
                Population: National Statistics Office, Nepal.
              </p>
            </section>
          )}

          {/* Incidents */}
          <section>
            <h3 className="mb-2 text-sm font-semibold">Incident history</h3>
            {detail.recent_incidents.some((i) => i.title.startsWith("[SAMPLE]")) && (
              <p className="mb-2 text-xs text-gray-500">
                Includes made-up records, marked [SAMPLE], and their figures.
              </p>
            )}
            <div className="grid grid-cols-2 gap-2">
              <Stat label="Incidents" value={String(detail.incident_summary.incidents)} />
              <Stat label="Deaths" value={String(detail.incident_summary.deaths)} />
              <Stat label="Families affected" value={npr.format(detail.incident_summary.families_affected)} />
              <Stat label="Loss (NPR)" value={npr.format(detail.incident_summary.estimated_loss_npr)} />
            </div>

            {chartData.length > 0 ? (
              <div className="mt-3 h-36 w-full">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={chartData}>
                    <XAxis dataKey="year" tick={{ fontSize: 11 }} />
                    <YAxis allowDecimals={false} tick={{ fontSize: 11 }} width={24} />
                    <Tooltip />
                    <Bar dataKey="incidents" fill="#2563eb" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <p className="mt-3 text-sm text-gray-600">No recorded incidents in this area.</p>
            )}

            <ul className="mt-3 space-y-2">
              {detail.recent_incidents.slice(0, 5).map((i) => (
                <li key={i.external_id} className="rounded border border-gray-200 p-2 text-xs">
                  <div className="font-medium text-gray-900">{i.title}</div>
                  <div className="text-gray-600">
                    {new Date(i.incident_date).toLocaleDateString("en-GB")} · {i.hazard_type.replace("_", " ")}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        </div>
      )}
    </aside>
  );
}