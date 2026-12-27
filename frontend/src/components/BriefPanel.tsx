"use client";

import { useEffect, useRef, useState } from "react";
import { ApiError, postJSON, type WardBrief } from "@/lib/api";

type Role = "resident" | "ward_official";
type Lang = "en" | "ne" | "bilingual";

function errorMessage(e: unknown): string {
  if (e instanceof ApiError) {
    if (e.status === 429) return "The limit for AI briefs on this demo is reached. Please try again later.";
    if (e.status === 503) return "The AI service is busy right now. Please try again in a minute.";
    if (e.status === 502) return "The AI returned an unusable answer. Please try again.";
    if (e.status === 404) return "This area was not found.";
    if (e.status === 422) return "The request was not valid.";
  }
  return "Could not reach the server. Check your connection and try again.";
}

export default function BriefPanel({ code }: { code: string }) {
  const [role, setRole] = useState<Role>("resident");
  const [language, setLanguage] = useState<Lang>("en");
  const [brief, setBrief] = useState<WardBrief | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [elapsed, setElapsed] = useState(0);
  const ctrlRef = useRef<AbortController | null>(null);

  // Cancel any request still running if this panel disappears
  useEffect(() => () => ctrlRef.current?.abort(), []);

  // A simple seconds counter while waiting, so the wait feels honest
  useEffect(() => {
    if (!loading) return;
    setElapsed(0);
    const id = setInterval(() => setElapsed((s) => s + 1), 1000);
    return () => clearInterval(id);
  }, [loading]);

  async function generate() {
    if (loading) return; // ignore double clicks
    ctrlRef.current?.abort();
    const ctrl = new AbortController();
    ctrlRef.current = ctrl;

    setLoading(true);
    setError(null);
    setBrief(null);
    try {
      const data = await postJSON<WardBrief>("/ai/ward-brief", { unit_code: code, role, language }, ctrl.signal);
      if (!ctrl.signal.aborted) setBrief(data);
    } catch (e) {
      if ((e as Error).name === "AbortError") return;
      setError(errorMessage(e));
    } finally {
      if (ctrlRef.current === ctrl) setLoading(false);
    }
  }

  return (
    <section>
      <h3 className="mb-2 text-sm font-semibold">Preparedness brief (AI)</h3>

      <div className="grid grid-cols-2 gap-2">
        <label className="text-xs text-gray-700">
          I am a
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            disabled={loading}
            className="mt-1 w-full rounded border border-gray-300 bg-white p-1 text-sm text-gray-900"
          >
            <option value="resident">Resident</option>
            <option value="ward_official">Ward official</option>
          </select>
        </label>
        <label className="text-xs text-gray-700">
          Language
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as Lang)}
            disabled={loading}
            className="mt-1 w-full rounded border border-gray-300 bg-white p-1 text-sm text-gray-900"
          >
            <option value="en">English</option>
            <option value="ne">नेपाली</option>
            <option value="bilingual">Both</option>
          </select>
        </label>
      </div>

      <button
        onClick={generate}
        disabled={loading}
        className="mt-2 w-full rounded bg-blue-600 px-3 py-2 text-sm font-medium text-white hover:bg-blue-700 disabled:cursor-not-allowed disabled:bg-blue-300"
      >
        {loading ? `Generating... ${elapsed}s` : brief ? "Generate again" : "Generate preparedness brief"}
      </button>
      {loading && (
        <p className="mt-1 text-xs text-gray-600">
          This can take 10 to 30 seconds when the AI service is busy.
        </p>
      )}

      {error && (
        <div role="alert" className="mt-2 rounded bg-red-50 p-2 text-sm text-red-800">
          {error}
        </div>
      )}

      {brief && (
        <div className="mt-3 space-y-3 text-sm">
          <p className="whitespace-pre-line text-gray-900">{brief.risk_summary}</p>

          <div>
            <h4 className="mb-1 font-semibold">Immediate actions</h4>
            <ol className="space-y-2">
              {brief.immediate_actions.map((a) => (
                <li key={a.priority + a.action} className="rounded border border-gray-200 p-2">
                  <div className="whitespace-pre-line font-medium text-gray-900">
                    {a.priority}. {a.action}
                  </div>
                  <div className="whitespace-pre-line text-xs text-gray-700">{a.rationale}</div>
                </li>
              ))}
            </ol>
          </div>

          {brief.nearest_safe_zones_or_protocols.length > 0 && (
            <div>
              <h4 className="mb-1 font-semibold">Safe zones and protocols</h4>
              <ul className="list-disc space-y-1 pl-5 text-gray-900">
                {brief.nearest_safe_zones_or_protocols.map((p, i) => (
                  <li key={i} className="whitespace-pre-line">{p}</li>
                ))}
              </ul>
            </div>
          )}

          {brief.data_gaps.length > 0 && (
            <div className="rounded bg-amber-50 p-2 text-xs text-amber-900">
              <div className="mb-1 font-semibold">Missing information</div>
              <ul className="list-disc space-y-0.5 pl-4">
                {brief.data_gaps.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            </div>
          )}

          <div>
            <h4 className="mb-1 font-semibold">Sources</h4>
            {brief.citations.length > 0 ? (
              <ul className="list-disc space-y-0.5 pl-5 text-xs text-gray-700">
                {brief.citations.map((c, i) => (
                  <li key={i}>
                    {c.source_title}
                    {c.section_ref ? `, section ${c.section_ref}` : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-gray-600">No guidance documents were cited.</p>
            )}
            <p className="mt-1 text-xs text-gray-600">
              Rainfall based on data from Open-Meteo or MET Norway, when available.
            </p>
          </div>

          <p className="border-t border-gray-200 pt-2 text-[11px] text-gray-600 whitespace-pre-line">
            {brief.disclaimer}
          </p>
        </div>
      )}
    </section>
  );
}