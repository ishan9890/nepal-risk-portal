"use client";

import { DEFAULT_WEIGHTS, INDICATORS, type Weights } from "@/lib/risk";

type Props = { weights: Weights; onChange: (w: Weights) => void };

export default function WeightPanel({ weights, onChange }: Props) {
  const total = Object.values(weights).reduce((a, b) => a + b, 0);

  return (
    <div className="absolute bottom-3 left-14 z-10 w-64 rounded bg-white/95 p-3 text-sm text-gray-900 shadow">
      <div className="mb-2 flex items-center justify-between">
        <span className="font-semibold">Risk weights</span>
        <button
          onClick={() => onChange({ ...DEFAULT_WEIGHTS })}
          className="rounded bg-gray-200 px-2 py-0.5 text-xs hover:bg-gray-300"
        >
          Reset
        </button>
      </div>

      {INDICATORS.map(({ key, label }) => (
        <label key={key} className="mb-1 block">
          <div className="flex justify-between text-xs">
            <span>{label}</span>
            <span className="tabular-nums">
              {total > 0 ? Math.round((weights[key] / total) * 100) : 0}%
            </span>
          </div>
          <input
            type="range"
            min={0}
            max={100}
            value={weights[key]}
            onChange={(e) => onChange({ ...weights, [key]: Number(e.target.value) })}
            className="w-full"
          />
        </label>
      ))}
      <p className="mt-1 text-[11px] text-gray-500">
        Percentages show each factor&apos;s share of the total. Demo data.
      </p>
    </div>
  );
}