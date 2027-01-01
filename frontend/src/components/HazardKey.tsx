"use client";

import { useState } from "react";
import { DEFAULT_WEIGHTS, HAZARDS, NO_DATA_COLOUR, RAMP, type HazardMode, type Weights } from "@/lib/risk";

type Props = {
  mode: HazardMode;
  onMode: (mode: HazardMode) => void;
  mix: Weights;
  onMix: (mix: Weights) => void;
};

const MODES: { key: HazardMode; label: string }[] = [{ key: "all", label: "All three" }, ...HAZARDS];
const GRADIENT = `linear-gradient(to right, ${RAMP.map(([at, colour]) => `${colour} ${at}%`).join(", ")})`;

/** The map's legend, which is also where you choose what the colours show. */
export default function HazardKey({ mode, onMode, mix, onMix }: Props) {
  const [open, setOpen] = useState(false);
  const total = Object.values(mix).reduce((a, b) => a + b, 0);

  return (
    <section
      aria-label="Map colours"
      className="absolute inset-x-2 bottom-7 z-10 rounded-lg bg-white p-2.5 text-sm shadow-[0_2px_10px_rgb(15_37_43/0.2)] md:inset-x-auto md:bottom-9 md:left-4 md:w-84 md:p-3.5"
    >
      <div role="group" aria-label="Colour the wards by" className="flex justify-between gap-0.5 rounded-md bg-wash p-0.5">
        {MODES.map(({ key, label }) => (
          <button
            key={key}
            aria-pressed={mode === key}
            onClick={() => onMode(key)}
            className={`min-h-8 grow rounded px-2 transition-colors ${mode === key ? "bg-ink font-medium text-white" : "text-ink-soft hover:text-ink"}`}
          >
            {label}
          </button>
        ))}
      </div>

      {/* One line on a phone, where the map has little room */}
      <div className="mt-2.5 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-soft md:justify-between md:gap-y-1">
        <span className="md:order-2">Lower</span>
        <span className="h-2.5 grow rounded-sm md:order-1 md:basis-full" style={{ background: GRADIENT }} />
        <span className="order-1 md:order-4">Higher</span>
        <span className="order-2 ml-1 flex items-center gap-1.5 md:order-3">
          <span className="h-2.5 w-2.5 rounded-sm" style={{ background: NO_DATA_COLOUR }} />
          No data
        </span>
      </div>

      {mode === "all" && (
        <>
          <button
            aria-expanded={open}
            onClick={() => setOpen(!open)}
            className="text-link mt-1.5 block py-0.5"
          >
            {open ? "Hide the mix" : "Change the mix"}
          </button>
          {open && (
            <div className="mt-1">
              {HAZARDS.map(({ key, label }) => (
                <label key={key} className="grid grid-cols-[5rem_1fr_2.5rem] items-center gap-2">
                  {label}
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={mix[key]}
                    onChange={(e) => onMix({ ...mix, [key]: Number(e.target.value) })}
                    className="range"
                    style={{ "--fill": `${mix[key]}%` } as React.CSSProperties}
                  />
                  <span className="text-right tabular-nums">
                    {total > 0 ? Math.round((mix[key] / total) * 100) : 0}%
                  </span>
                </label>
              ))}
              <div className="mt-1 flex justify-between gap-3 text-[13px] text-ink-soft">
                <span>{total > 0 ? "Each hazard’s share of the colour." : "Raise at least one slider to colour the map."}</span>
                <button onClick={() => onMix({ ...DEFAULT_WEIGHTS })} className="text-link shrink-0 text-ink">
                  Reset
                </button>
              </div>
            </div>
          )}
        </>
      )}
    </section>
  );
}
