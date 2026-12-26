"use client";

import { useCallback, useState } from "react";
import RiskMap from "./RiskMap";
import WardDrawer from "./WardDrawer";
import WeightPanel from "./WeightPanel";
import { levelFor, type MapView } from "@/lib/admin";
import { DEFAULT_WEIGHTS, type Weights } from "@/lib/risk";

export default function MapShell() {
  const [view, setView] = useState<MapView>({ path: [] });
  const [selected, setSelected] = useState<string | null>(null);
  const [weights, setWeights] = useState<Weights>({ ...DEFAULT_WEIGHTS });

  const navigate = useCallback((next: MapView) => {
    setSelected(null); // the open ward belongs to the area being left
    setView(next);
  }, []);

  return (
    <div className="relative h-full w-full">
      <RiskMap
        view={view}
        onNavigate={navigate}
        selectedCode={selected}
        onSelect={setSelected}
        weights={weights}
      />
      {/* Only wards have scores, so the sliders have nothing to change above them. */}
      {levelFor(view.path).level === "ward" && (
        <WeightPanel weights={weights} onChange={setWeights} />
      )}
      <WardDrawer code={selected} onClose={() => setSelected(null)} weights={weights} />
    </div>
  );
}
