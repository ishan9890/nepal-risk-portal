"use client";

import { useState } from "react";
import { levelFor, type UnitCollection, type UnitProperties } from "@/lib/admin";
import { KATHMANDU_VALLEY, locate, resolvePlace, VALLEY_DISTRICTS, wardNumber, type Place } from "@/lib/place";
import { computeScore, type Weights } from "@/lib/risk";
import type { LoadState } from "@/lib/useUnits";
import Icon from "./icons";
import RankStrip from "./RankStrip";

const FILTER_FROM = 9;

type Props = {
  place: Place;
  units: UnitCollection;
  load: LoadState;
  slow: boolean;
  onRetry: () => void;
  weights: Weights;
  hovered: string | null;
  onHover: (code: string | null) => void;
  onGo: (place: Place) => void;
};

function Start({ onGo }: { onGo: (place: Place) => void }) {
  const [finding, setFinding] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);

  function findMine() {
    if (!navigator.geolocation) {
      setProblem("This browser cannot share a location. Choose your province below.");
      return;
    }
    setFinding(true);
    setProblem(null);
    navigator.geolocation.getCurrentPosition(
      async ({ coords }) => {
        try {
          onGo(await resolvePlace(await locate(coords.latitude, coords.longitude)));
        } catch (e) {
          setProblem(
            (e as Error).message.includes("404")
              ? "Your location is outside the wards on this map. Choose a province below."
              : "Could not look up your ward. Try again, or choose your province below.",
          );
          setFinding(false);
        }
      },
      () => {
        setFinding(false);
        setProblem("Could not get your location. Choose your province below.");
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  return (
    <div className="border-b border-line px-5 pb-5 pt-4">
      <p className="leading-snug">
        Compare modelled flood, landslide and earthquake hazard between Nepal&apos;s wards. Open a province to
        begin, or go straight to your own ward.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        <button onClick={findMine} disabled={finding} className="btn btn-ink">
          <Icon name="locate" />
          {finding ? "Finding your ward..." : "Find my ward"}
        </button>
        <button onClick={() => onGo(KATHMANDU_VALLEY)} className="btn btn-line">
          Kathmandu Valley
        </button>
      </div>
      {problem && (
        <p role="alert" className="mt-2 text-sm text-alarm">
          {problem}
        </p>
      )}
    </div>
  );
}

/** Everything inside the open area. The same choices as on the map, for keyboards and small screens too. */
export default function PlaceList({
  place, units, load, slow, onRetry, weights, hovered, onHover, onGo,
}: Props) {
  const [filter, setFilter] = useState("");
  const [byScore, setByScore] = useState(false);
  const { level, one, many } = levelFor(place.path);
  const isWard = level === "ward";

  const open = (u: UnitProperties) =>
    onGo(
      isWard
        ? { path: place.path, ward: u.unit_code }
        : { path: [...place.path, { code: u.unit_code, name: u.name_en, name_ne: u.name_ne }], ward: null },
    );

  // The valley is a part of Bagmati, so only its own districts are listed
  const listed = place.focus
    ? units.features.filter((f) => VALLEY_DISTRICTS.includes(f.properties.unit_code))
    : units.features;
  const all = listed.map(({ properties: u }) => ({ u, score: isWard ? computeScore(u, weights) : null }));
  const text = filter.trim().toLowerCase();
  const rows = all.filter(({ u }) => !text || u.name_en.toLowerCase().includes(text) || u.name_ne?.includes(text));
  if (isWard && byScore) rows.sort((a, b) => (b.score ?? -1) - (a.score ?? -1));
  else if (isWard) rows.sort((a, b) => wardNumber(a.u.unit_code) - wardNumber(b.u.unit_code));
  else rows.sort((a, b) => a.u.name_en.localeCompare(b.u.name_en));

  const rowEvents = (code: string) => ({
    onMouseEnter: () => onHover(code),
    onMouseLeave: () => onHover(null),
    onFocus: () => onHover(code),
    onBlur: () => onHover(null),
  });
  const rowClass = (code: string) =>
    `group w-full px-5 text-left transition-colors ${hovered === code ? "bg-wash" : ""}`;

  return (
    <>
      {place.path.length === 0 && <Start onGo={onGo} />}

      <div role="status" className="sr-only">
        {load === "ready" && `${all.length} ${all.length === 1 ? one : many}`}
      </div>

      {load === "loading" && (
        <div className="px-5 py-4">
          <p className="text-ink-soft">
            {slow ? "Waking up the demo server. The first visit can take about a minute..." : `Loading ${many}...`}
          </p>
          <div aria-hidden="true" className="mt-4 space-y-5">
            {[62, 48, 70, 54, 44].map((width) => (
              <div key={width} className="h-3 animate-pulse rounded-sm bg-line" style={{ width: `${width}%` }} />
            ))}
          </div>
        </div>
      )}

      {load === "error" && (
        <div role="alert" className="px-5 py-4">
          <p>Could not load the {many}. Check your connection, then try again.</p>
          <button onClick={onRetry} className="btn btn-line mt-3">
            Try again
          </button>
        </div>
      )}

      {load === "ready" && (
        <>
          <div className="flex min-h-12 items-center justify-between gap-3 px-5 pt-3">
            <h2 className="heading">
              {all.length} {all.length === 1 ? one : many}
            </h2>
            {isWard ? (
              <label className="flex items-center gap-2 text-sm text-ink-soft">
                Sort by
                <select
                  value={byScore ? "score" : "number"}
                  onChange={(e) => setByScore(e.target.value === "score")}
                  className="min-h-9 rounded-md border border-[#a7b8bc] bg-white px-2 text-ink"
                >
                  <option value="number">Ward number</option>
                  <option value="score">Highest hazard</option>
                </select>
              </label>
            ) : (
              all.length >= FILTER_FROM && (
                <input
                  type="search"
                  value={filter}
                  onChange={(e) => setFilter(e.target.value)}
                  placeholder="Type a name"
                  aria-label={`Find a ${one} by name`}
                  className="field !min-h-9 max-w-48"
                />
              )
            )}
          </div>

          <ul className="pb-4 pt-1">
            {rows.map(({ u, score }) =>
              isWard ? (
                <li key={u.unit_code}>
                  <button
                    onClick={() => open(u)}
                    {...rowEvents(u.unit_code)}
                    className={`${rowClass(u.unit_code)} grid min-h-10 grid-cols-[4.5rem_1fr_3.75rem] items-center gap-3`}
                  >
                    <span className="font-medium">Ward {wardNumber(u.unit_code)}</span>
                    <RankStrip score={score} />
                    <span className="text-right tabular-nums text-ink-soft">
                      {score !== null ? Math.round(score) : "No data"}
                    </span>
                  </button>
                </li>
              ) : (
                <li key={u.unit_code}>
                  <button
                    onClick={() => open(u)}
                    {...rowEvents(u.unit_code)}
                    className={`${rowClass(u.unit_code)} flex min-h-12 items-center gap-3 py-1.5`}
                  >
                    <span className="min-w-0 grow leading-tight">
                      <span className="text-[17px] font-medium">{u.name_en}</span>
                      {u.name_ne && (
                        <span lang="ne" className="ml-2 text-ink-soft">
                          {u.name_ne}
                        </span>
                      )}
                    </span>
                    <Icon name="next" className="text-mist transition-transform group-hover:translate-x-0.5 group-hover:text-ink" />
                  </button>
                </li>
              ),
            )}
          </ul>
          {rows.length === 0 && all.length > 0 && (
            <p className="px-5 pb-5 text-ink-soft">No {one} here matches “{filter}”. Check the spelling, or go up one level.</p>
          )}
          {all.length === 0 && <p className="px-5 pb-5 text-ink-soft">No {many} are recorded for this area.</p>}
          {!isWard && (
            <p className="border-t border-line px-5 py-4 text-sm text-ink-soft">
              Hazard is scored ward by ward, so colours appear once you open a palika.
            </p>
          )}
        </>
      )}
    </>
  );
}
