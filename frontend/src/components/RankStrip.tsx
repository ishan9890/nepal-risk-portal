import { scoreColour } from "@/lib/risk";

type Props = {
  score: number | null;
  /** Scores of the other wards in the same palika, drawn as faint ticks. */
  others?: number[];
  large?: boolean;
};

/** Where a ward stands between Nepal's lowest (left) and highest (right) hazard scores. */
export default function RankStrip({ score, others = [], large = false }: Props) {
  return (
    <span aria-hidden="true" className={`relative block w-full ${large ? "h-7" : "h-4"}`}>
      <span className="absolute inset-x-0 top-1/2 h-px bg-[#b4c3c6]" />
      {others.map((s, i) => (
        <span
          key={i}
          className="absolute top-1/2 h-3 w-0.5 -translate-x-1/2 -translate-y-1/2 opacity-80"
          style={{ left: `${s}%`, background: scoreColour(s) }}
        />
      ))}
      {score !== null && (
        <span
          className={`absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rounded-full border border-ink transition-[left,background-color] duration-300 ease-out-soft ${large ? "h-5 w-5 border-2" : "h-3 w-3"}`}
          style={{ left: `${score}%`, background: scoreColour(score) }}
        />
      )}
    </span>
  );
}
