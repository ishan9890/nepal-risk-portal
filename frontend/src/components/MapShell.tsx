"use client";

import { useCallback, useEffect, useState } from "react";
import ReportForm from "./ReportForm";
import RiskMap from "./RiskMap";
import WardDrawer from "./WardDrawer";
import WeightPanel from "./WeightPanel";
import { levelFor, type MapView } from "@/lib/admin";
import { fetchPublicReports, type Pin, type PublicReports } from "@/lib/reports";
import { DEFAULT_WEIGHTS, type Weights } from "@/lib/risk";

export default function MapShell() {
  const [view, setView] = useState<MapView>({ path: [] });
  const [selected, setSelected] = useState<string | null>(null);
  const [weights, setWeights] = useState<Weights>({ ...DEFAULT_WEIGHTS });
  const [reports, setReports] = useState<PublicReports | null>(null);
  const [reporting, setReporting] = useState(false);
  const [pin, setPin] = useState<Pin | null>(null);

  const navigate = useCallback((next: MapView) => {
    setSelected(null); // the open ward belongs to the area being left
    setView(next);
  }, []);

  // The map works without the reports, so a failure here only leaves them out.
  useEffect(() => {
    const ctrl = new AbortController();
    fetchPublicReports(ctrl.signal).then(setReports, () => {});
    return () => ctrl.abort();
  }, []);

  const openForm = () => {
    setSelected(null);
    setReporting(true);
  };
  const closeForm = () => {
    setReporting(false);
    setPin(null);
  };

  return (
    <div className="relative h-full w-full">
      <RiskMap
        view={view}
        onNavigate={navigate}
        selectedCode={selected}
        onSelect={setSelected}
        weights={weights}
        reports={reports}
        reporting={reporting}
        onReport={openForm}
        pin={pin}
        onPin={setPin}
      />
      {/* Only wards have scores, so the sliders have nothing to change above them. */}
      {levelFor(view.path).level === "ward" && !reporting && (
        <WeightPanel weights={weights} onChange={setWeights} />
      )}
      {reporting ? (
        <ReportForm pin={pin} onPin={setPin} onClose={closeForm} />
      ) : (
        <WardDrawer code={selected} onClose={() => setSelected(null)} weights={weights} />
      )}
    </div>
  );
}
