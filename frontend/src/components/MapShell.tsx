"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import HazardKey from "./HazardKey";
import PlaceHeader from "./PlaceHeader";
import PlaceList from "./PlaceList";
import ReportForm from "./ReportForm";
import RiskMap from "./RiskMap";
import WardDetails from "./WardDetails";
import { levelFor, type UnitProperties } from "@/lib/admin";
import { NEPAL, placeKeyFromUrl, placeUrl, resolvePlace, wardNumber, type Place } from "@/lib/place";
import { fetchPublicReports, type Pin, type PublicReports } from "@/lib/reports";
import { DEFAULT_WEIGHTS, weightsFor, type HazardMode, type Weights } from "@/lib/risk";
import { useUnits } from "@/lib/useUnits";

const depthOf = (place: Place | null) => (place ? place.path.length + (place.ward ? 1 : 0) : 0);

export default function MapShell() {
  // null until the address of the page has been read
  const [place, setPlace] = useState<Place | null>(null);
  const [lost, setLost] = useState(false);
  const [deeper, setDeeper] = useState(true);
  const [hovered, setHovered] = useState<string | null>(null);
  const [mode, setMode] = useState<HazardMode>("all");
  const [mix, setMix] = useState<Weights>({ ...DEFAULT_WEIGHTS });
  const [reports, setReports] = useState<PublicReports | null>(null);
  const [reporting, setReporting] = useState(false);
  const [pin, setPin] = useState<Pin | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const placeRef = useRef<Place | null>(null);

  const weights = useMemo(() => weightsFor(mode, mix), [mode, mix]);
  const { units, around, load, slow, retry } = useUnits(place?.path ?? null);

  const show = useCallback((next: Place) => {
    setDeeper(depthOf(next) >= depthOf(placeRef.current));
    placeRef.current = next;
    setHovered(null);
    setLost(false);
    setPlace(next);
  }, []);

  const go = useCallback(
    (next: Place) => {
      window.history.pushState(null, "", placeUrl(next));
      show(next);
    },
    [show],
  );

  // Open the place in the address, now and whenever the back or forward button changes it
  useEffect(() => {
    let ctrl = new AbortController();
    const read = () => {
      ctrl.abort();
      ctrl = new AbortController();
      const { signal } = ctrl;
      resolvePlace(placeKeyFromUrl(), signal).then(
        (next) => {
          if (!signal.aborted) show(next);
        },
        () => {
          if (signal.aborted) return;
          show(NEPAL);
          setLost(true);
        },
      );
    };
    read();
    window.addEventListener("popstate", read);
    return () => {
      ctrl.abort();
      window.removeEventListener("popstate", read);
    };
  }, [show]);

  // The map works without the reports, so a failure here only leaves them out.
  useEffect(() => {
    const ctrl = new AbortController();
    fetchPublicReports(ctrl.signal).then(setReports, () => {});
    return () => ctrl.abort();
  }, []);

  const wardsShown = place !== null && levelFor(place.path).level === "ward";
  const wards: UnitProperties[] = useMemo(
    () =>
      wardsShown && load === "ready"
        ? units.features.map((f) => f.properties).sort((a, b) => wardNumber(a.unit_code) - wardNumber(b.unit_code))
        : [],
    [wardsShown, load, units],
  );

  // Keep the tab and the scroll position while stepping from ward to ward
  const bodyKey = place ? (place.ward ? "ward" : `${place.path.at(-1)?.code}${place.focus ? "-focus" : ""}`) : "start";
  useEffect(() => {
    bodyRef.current?.scrollTo(0, 0);
  }, [bodyKey]);

  const closeForm = () => {
    setReporting(false);
    setPin(null);
  };

  const openUnit = useCallback(
    (unit: UnitProperties) => {
      if (!place) return;
      if (unit.admin_level === "ward") go({ path: place.path, ward: unit.unit_code });
      else {
        const crumb = { code: unit.unit_code, name: unit.name_en, name_ne: unit.name_ne };
        go({ path: [...place.path, crumb], ward: null });
      }
    },
    [go, place],
  );
  const openNeighbour = useCallback(
    (unit: UnitProperties) => {
      if (!place) return;
      const crumb = { code: unit.unit_code, name: unit.name_en, name_ne: unit.name_ne };
      go({ path: [...place.path.slice(0, -1), crumb], ward: null });
    },
    [go, place],
  );

  return (
    <div className="grid h-dvh grid-rows-[auto_44dvh_minmax(0,1fr)] md:grid-cols-[minmax(20rem,26rem)_1fr] md:grid-rows-[auto_minmax(0,1fr)]">
      <div className="on-ink flex items-center justify-between gap-3 bg-ink-deep px-5 py-2.5 text-white">
        <button onClick={() => go(NEPAL)} className="rounded text-[17px] font-semibold">
          Nepal Risk Portal
        </button>
        {!reporting && (
          <button
            onClick={() => setReporting(true)}
            className="btn !min-h-9 bg-white text-ink hover:bg-wash"
          >
            Report a hazard
          </button>
        )}
      </div>

      <main className="relative order-last flex min-h-0 flex-col bg-white md:order-none md:col-start-1 md:row-start-2">
        {reporting ? (
          <ReportForm pin={pin} onPin={setPin} onClose={closeForm} />
        ) : (
          <>
            <PlaceHeader place={place ?? NEPAL} wards={wards.map((w) => w.unit_code)} onGo={go} />
            <div ref={bodyRef} className="min-h-0 flex-1 overflow-y-auto overflow-x-hidden">
              {lost && (
                <p role="alert" className="bg-caution-wash px-5 py-2.5 text-sm">
                  That link could not be opened, so here is the whole country.
                </p>
              )}
              <div key={bodyKey} className={deeper ? "enter-deeper" : "enter-back"}>
                {place?.ward && load !== "error" ? (
                  <WardDetails code={place.ward} wards={wards} mode={mode} weights={weights} />
                ) : (
                  <PlaceList
                    place={place ?? NEPAL}
                    units={units}
                    load={load}
                    slow={slow}
                    onRetry={retry}
                    weights={weights}
                    hovered={hovered}
                    onHover={setHovered}
                    onGo={go}
                  />
                )}
              </div>
            </div>
            <footer className="border-t border-line bg-caution-wash px-5 py-2.5 text-sm leading-snug">
              <strong className="font-semibold">Early demo, not an official risk assessment.</strong> Do not use it
              for safety decisions. In danger, call <a href="tel:100" className="text-link">Police 100</a>.
            </footer>
          </>
        )}
      </main>

      <div className="relative min-h-0 md:col-start-2 md:row-span-2 md:row-start-1">
        <RiskMap
          view={place}
          units={units}
          around={around}
          ready={load === "ready"}
          onOpen={openUnit}
          onOpenNeighbour={openNeighbour}
          selectedCode={place?.ward ?? null}
          hovered={hovered}
          onHover={setHovered}
          weights={weights}
          reports={reports}
          reporting={reporting}
          pin={pin}
          onPin={setPin}
        />
        {/* Only wards have scores, so there are no colours to explain above them. */}
        {wardsShown && !reporting && <HazardKey mode={mode} onMode={setMode} mix={mix} onMix={setMix} />}
      </div>
    </div>
  );
}
