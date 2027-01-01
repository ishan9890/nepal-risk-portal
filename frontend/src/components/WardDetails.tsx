"use client";

import { useEffect, useState } from "react";
import type { UnitProperties } from "@/lib/admin";
import { getJSON, type WardDetail } from "@/lib/api";
import { computeScore, HAZARDS, rankLabel, type HazardMode, type HazardValues, type Weights } from "@/lib/risk";
import { fetchRainfall, type Weather } from "@/lib/weather";
import BriefPanel from "./BriefPanel";
import RankStrip from "./RankStrip";

const number = new Intl.NumberFormat("en-IN");

const TABS = [
  { key: "hazard", label: "Hazard" },
  { key: "prepare", label: "Prepare" },
  { key: "history", label: "Past disasters" },
] as const;
type Tab = (typeof TABS)[number]["key"];

/** The modelled value behind a score, in plain words. */
const EXPLAIN: Record<(typeof HAZARDS)[number]["key"], (v: HazardValues) => string | null> = {
  flood: (v) =>
    v.flood_area_pct != null
      ? `${v.flood_area_pct}% of the land is under water in a modelled 1-in-100-year river flood.`
      : null,
  landslide: (v) =>
    v.landslide_susceptibility === 0
      ? "The landslide map is empty here, as it is for most flat land."
      : v.landslide_susceptibility != null
        ? `Average susceptibility to rain-triggered landslides is ${v.landslide_susceptibility}, on a scale of 0 to 1.`
        : null,
  earthquake: (v) =>
    v.earthquake_pga_g != null
      ? `Shaking of ${v.earthquake_pga_g} g has a 10% chance of being exceeded in 50 years.`
      : null,
};

function SourceLink({ href, children }: { href: string; children: React.ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noreferrer" className="text-link">
      {children}
    </a>
  );
}

function HazardTab({
  unit, wards, mode, weights,
}: { unit: UnitProperties; wards: UnitProperties[]; mode: HazardMode; weights: Weights }) {
  const score = computeScore(unit, weights);
  const values = unit.indicator_breakdown;
  const others = wards.filter((w) => w.unit_code !== unit.unit_code);
  const title = mode === "all" ? "Overall hazard" : `${HAZARDS.find((h) => h.key === mode)!.label} hazard`;

  return (
    <>
      <section>
        <div className="flex items-baseline justify-between gap-3">
          <h2 className="heading">{title}</h2>
          <span className="tabular-nums">{score !== null ? `${Math.round(score)} out of 100` : ""}</span>
        </div>
        <p className="text-xl font-medium leading-snug">{rankLabel(score)}</p>
        <div className="mt-2">
          <RankStrip
            large
            score={score}
            others={others.map((w) => computeScore(w, weights)).filter((s) => s !== null)}
          />
          <div className="mt-0.5 flex justify-between text-sm text-ink-soft">
            <span>Lower</span>
            <span>Higher</span>
          </div>
        </div>
        <p className="mt-2 text-sm text-ink-soft">
          The circle is this ward. The thin marks are the other wards in this palika. This compares modelled
          hazard between wards. It is not an official risk rating, and a low score does not mean the ward is safe.
        </p>
      </section>

      {values?.method && (
        <section className="mt-6">
          <h2 className="heading">What the score is made of</h2>
          <dl>
            {HAZARDS.map(({ key, label }) => {
              const own = unit[`${key}_score`];
              const detail = EXPLAIN[key](values);
              return (
                <div key={key} className="border-b border-line py-3 last:border-0">
                  <div className="grid grid-cols-[5.5rem_1fr_3.75rem] items-center gap-3">
                    <dt className="font-medium">{label}</dt>
                    <dd>
                      <RankStrip score={own} />
                    </dd>
                    <dd className="text-right tabular-nums">{own !== null ? Math.round(own) : "No data"}</dd>
                  </div>
                  {detail && <dd className="mt-0.5 text-sm text-ink-soft">{detail}</dd>}
                </div>
              );
            })}
          </dl>
        </section>
      )}
    </>
  );
}

function About() {
  return (
    <details className="mt-6 border-t border-line pt-3 text-sm text-ink-soft">
      <summary className="font-medium text-ink">How the scores work, and their sources</summary>
      <p className="mt-2">
        A score of 80 means higher than 80% of Nepal&apos;s wards. The flood model covers rivers, not flooding
        from heavy rain alone, and the earthquake grid (about 2.8 km) is coarser than many wards.
      </p>
      <p className="mt-2">
        Sources: <SourceLink href="https://zenodo.org/records/19053959">METEOR/Fathom</SourceLink> (ODbL),{" "}
        <SourceLink href="https://zenodo.org/records/8307964">Kincey et al.</SourceLink> (CC BY 4.0),{" "}
        <SourceLink href="https://zenodo.org/records/19002227">METEOR/GEM</SourceLink> (CC BY-NC-SA 4.0).
        Population: National Statistics Office, Nepal, 2021 census.
      </p>
    </details>
  );
}

const RAIN_LEVELS = { low: "Low", moderate: "Moderate", high: "High", extreme: "Extreme" };

function Rainfall({ weather, failed }: { weather: Weather | null; failed: boolean }) {
  return (
    <section className="mt-6">
      <h2 className="heading">Rain in the next three days</h2>
      {weather ? (
        <>
          <dl className="mt-2 grid grid-cols-3 rounded-md bg-water-wash">
            {(
              [
                ["24 hours", weather.rain_24h_mm],
                ["48 hours", weather.rain_48h_mm],
                ["72 hours", weather.rain_72h_mm],
              ] as const
            ).map(([label, mm]) => (
              <div key={label} className="flex flex-col-reverse px-3 py-2.5">
                <dt className="text-sm text-ink-soft">{label}</dt>
                <dd className="text-lg font-semibold leading-tight text-water">{mm} mm</dd>
              </div>
            ))}
          </dl>
          <p className="mt-2 text-sm text-ink-soft">
            <span className="font-medium text-ink">{RAIN_LEVELS[weather.alert_level]} rainfall level.</span> Totals
            from now, by Open-Meteo. The levels are illustrative, not official warnings.
          </p>
        </>
      ) : (
        <p className="mt-1 min-h-26 text-ink-soft">
          {failed ? "The rainfall forecast is unavailable right now." : "Loading the forecast..."}
        </p>
      )}
    </section>
  );
}

function HistoryTab({ detail }: { detail: WardDetail }) {
  const { incident_summary: sum, recent_incidents: incidents } = detail;
  if (sum.incidents === 0) {
    return (
      <p className="text-ink-soft">
        No disasters are recorded for this ward. The records are incomplete, so this does not mean that none
        happened.
      </p>
    );
  }

  const byYear = new Map<number, number>();
  for (const i of incidents) {
    const year = new Date(i.incident_date).getFullYear();
    byYear.set(year, (byYear.get(year) ?? 0) + 1);
  }
  const first = Math.min(...byYear.keys());
  const last = Math.max(...byYear.keys());
  const years = Array.from({ length: last - first + 1 }, (_, i) => first + i);
  const most = Math.max(...byYear.values());

  return (
    <>
      {incidents.some((i) => i.title.startsWith("[SAMPLE]")) && (
        <p className="mb-4 rounded-md bg-caution-wash px-3 py-2 text-sm">
          Includes made-up records, marked [SAMPLE], and their figures.
        </p>
      )}
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3">
        {(
          [
            ["Incidents", sum.incidents],
            ["Deaths", sum.deaths],
            ["Families affected", sum.families_affected],
            ["Losses in rupees", sum.estimated_loss_npr],
          ] as const
        ).map(([label, value]) => (
          <div key={label} className="flex flex-col-reverse">
            <dt className="text-sm text-ink-soft">{label}</dt>
            <dd className="text-lg font-semibold leading-tight">{number.format(value)}</dd>
          </div>
        ))}
      </dl>

      {years.length > 1 && years.length <= 20 && (
        <section className="mt-6">
          <h2 className="heading">{sum.incidents > incidents.length ? `Latest ${incidents.length} by year` : "By year"}</h2>
          <ol className="mt-2 flex items-end gap-1">
            {years.map((year, i) => {
              const count = byYear.get(year) ?? 0;
              const labelled = years.length <= 8 || i === 0 || i === years.length - 1;
              return (
                <li key={year} className="flex min-w-0 flex-1 flex-col items-center text-sm" title={`${year}: ${count}`}>
                  <span className="tabular-nums">{count || ""}</span>
                  <span
                    aria-hidden="true"
                    className="w-full max-w-10 rounded-t-sm bg-ink"
                    style={{ height: `${Math.max((count / most) * 64, 1)}px` }}
                  />
                  <span className={`mt-1 tabular-nums text-ink-soft ${labelled ? "" : "invisible"}`}>{year}</span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <section className="mt-6">
        <h2 className="heading">Most recent</h2>
        <ul>
          {incidents.slice(0, 5).map((i) => (
            <li key={i.external_id} className="border-b border-line py-2.5 last:border-0">
              <p className="font-medium leading-snug">{i.title}</p>
              <p className="text-sm text-ink-soft first-letter:uppercase">
                {i.hazard_type.replaceAll("_", " ")},{" "}
                {new Date(i.incident_date).toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}
              </p>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

type Props = {
  code: string;
  /** The wards of the open palika, with their scores. */
  wards: UnitProperties[];
  mode: HazardMode;
  weights: Weights;
};

export default function WardDetails({ code, wards, mode, weights }: Props) {
  const [tab, setTab] = useState<Tab>("hazard");
  const [loaded, setLoaded] = useState<WardDetail | null>(null);
  const [weather, setWeather] = useState<Weather | null>(null);
  const [weatherFailed, setWeatherFailed] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const ctrl = new AbortController();
    setWeather(null);
    setFailed(false);
    setWeatherFailed(false);

    // The database answer shows immediately, without waiting for the slower
    // external weather service, whose failure only affects the rainfall section.
    getJSON<WardDetail>(`/admin-units/${encodeURIComponent(code)}`, ctrl.signal)
      .then((ward) => {
        setLoaded(ward);
        fetchRainfall(ward.center, ctrl.signal)
          .then(setWeather)
          .catch(() => {
            if (!ctrl.signal.aborted) setWeatherFailed(true);
          });
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailed(true);
      });

    return () => ctrl.abort(); // cancel anything still in flight when the ward changes
  }, [code, attempt]);

  const detail = loaded?.unit.unit_code === code ? loaded : null;
  // The map has already loaded the scores, so they show without another wait.
  const unit = wards.find((w) => w.unit_code === code);

  function onTabKey(e: React.KeyboardEvent) {
    const by = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (!by) return;
    const next = TABS[(TABS.findIndex((t) => t.key === tab) + by + TABS.length) % TABS.length].key;
    setTab(next);
    document.getElementById(`tab-${next}`)?.focus();
  }

  const waiting = failed ? (
    <div role="alert">
      <p>Could not load this ward. Check your connection, then try again.</p>
      <button onClick={() => setAttempt((n) => n + 1)} className="btn btn-line mt-3">
        Try again
      </button>
    </div>
  ) : (
    <p role="status" className="text-ink-soft">
      Loading ward details...
    </p>
  );

  return (
    <div>
      <div
        role="tablist"
        aria-label="Ward information"
        onKeyDown={onTabKey}
        className="sticky top-0 z-10 flex gap-5 border-b border-line bg-white px-5"
      >
        {TABS.map(({ key, label }) => (
          <button
            key={key}
            id={`tab-${key}`}
            role="tab"
            aria-selected={tab === key}
            aria-controls="ward-panel"
            tabIndex={tab === key ? 0 : -1}
            onClick={() => setTab(key)}
            className={`-mb-px min-h-12 border-b-[3px] pt-0.5 transition-colors ${tab === key ? "border-ink font-semibold" : "border-transparent text-ink-soft hover:text-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>

      <div id="ward-panel" role="tabpanel" aria-labelledby={`tab-${tab}`} className="px-5 pb-6 pt-4">
        {tab === "hazard" && (
          <>
            {unit && <HazardTab unit={unit} wards={wards} mode={mode} weights={weights} />}
            {detail ? (
              <>
                <Rainfall weather={weather} failed={weatherFailed} />
                <p className="mt-6">
                  {detail.unit.population !== null
                    ? `${number.format(detail.unit.population)} people lived here at the 2021 census.`
                    : "The population of this ward is not known."}
                </p>
              </>
            ) : (
              <div className="mt-6">{waiting}</div>
            )}
            <About />
          </>
        )}
        {/* Stays mounted, so a finished brief survives a look at the other tabs. */}
        <div hidden={tab !== "prepare"}>
          <BriefPanel key={code} code={code} />
        </div>
        {tab === "history" && (detail ? <HistoryTab detail={detail} /> : waiting)}
      </div>
    </div>
  );
}
