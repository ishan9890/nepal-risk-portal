"use client";

import { useState } from "react";
import RiskMap from "./RiskMap";
import WardDrawer from "./WardDrawer";
import WeightPanel from "./WeightPanel";
import { DEFAULT_WEIGHTS, type Weights } from "@/lib/risk";

export default function MapShell() {
  const [selected, setSelected] = useState<string | null>(null);
  const [weights, setWeights] = useState<Weights>({ ...DEFAULT_WEIGHTS });

  return (
    <div className="relative h-full w-full">
      <RiskMap selectedCode={selected} onSelect={setSelected} weights={weights} />
      <WeightPanel weights={weights} onChange={setWeights} />
      <WardDrawer code={selected} onClose={() => setSelected(null)} weights={weights} />
    </div>
  );
}