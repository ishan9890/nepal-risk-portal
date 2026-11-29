"use client";

import { useState } from "react";
import RiskMap from "./RiskMap";
import WardDrawer from "./WardDrawer";

export default function MapShell() {
  const [selected, setSelected] = useState<string | null>(null);

  return (
    <div className="relative h-full w-full">
      <RiskMap selectedCode={selected} onSelect={setSelected} />
      <WardDrawer code={selected} onClose={() => setSelected(null)} />
    </div>
  );
}