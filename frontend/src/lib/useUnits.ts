import { useEffect, useRef, useState } from "react";
import { fetchChildren, type Crumb, type UnitCollection } from "./admin";
import { rememberNames } from "./place";

export type LoadState = "loading" | "ready" | "error";

// The free API host sleeps when idle, so the first request can take about a minute.
const SLOW_LOAD_MS = 4000;
const EMPTY: UnitCollection = { type: "FeatureCollection", features: [] };

const keyOf = (path: Crumb[]) => path.at(-1)?.code ?? "";

/**
 * The units inside an area, and the areas around it. While a new area loads,
 * `units` still holds the previous one, so the map never goes blank.
 */
export function useUnits(path: Crumb[] | null) {
  const cache = useRef(new Map<string, UnitCollection>());
  const [shown, setShown] = useState<{ key: string | null; units: UnitCollection }>({ key: null, units: EMPTY });
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [around, setAround] = useState<UnitCollection>(EMPTY);
  const [slow, setSlow] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const key = path && keyOf(path);

  useEffect(() => {
    if (!path || key === null) return;
    const ctrl = new AbortController();

    const load = async (area: Crumb[]) => {
      const cached = cache.current.get(keyOf(area));
      if (cached) return cached;
      const units = await fetchChildren(area, ctrl.signal);
      cache.current.set(keyOf(area), units);
      rememberNames(units.features.map((f) => f.properties));
      return units;
    };

    setFailedKey(null);
    load(path)
      .then(async (units) => {
        if (ctrl.signal.aborted) return;
        setShown({ key, units });
        // The neighbours are only context, so they load second and may fail quietly.
        const neighbours = path.length ? await load(path.slice(0, -1)).catch(() => EMPTY) : EMPTY;
        if (!ctrl.signal.aborted) setAround(neighbours);
      })
      .catch(() => {
        if (!ctrl.signal.aborted) setFailedKey(key);
      });
    return () => ctrl.abort(); // a newer area replaces this one
    // A path is identified by its last code.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, attempt]);

  const load: LoadState = key !== null && shown.key === key ? "ready" : key !== null && failedKey === key ? "error" : "loading";

  useEffect(() => {
    if (load !== "loading") return;
    const id = setTimeout(() => setSlow(true), SLOW_LOAD_MS);
    return () => {
      clearTimeout(id);
      setSlow(false);
    };
  }, [load]);

  return { units: shown.units, around, load, slow, retry: () => setAttempt((n) => n + 1) };
}
