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

  const label = "block text-sm text-ink-soft";

  return (
    <section>
      <h2 className="heading">Preparedness brief</h2>
      <p className="mt-0.5 text-sm text-ink-soft">
        An AI writes a short plan from this ward&apos;s scores, its forecast and guidance documents.
      </p>

      <div className="mt-3 grid grid-cols-2 gap-3">
        <label className={label}>
          Written for
          <select
            value={role}
            onChange={(e) => setRole(e.target.value as Role)}
            disabled={loading}
            className="field mt-1 text-base text-ink"
          >
            <option value="resident">Residents</option>
            <option value="ward_official">Ward officials</option>
          </select>
        </label>
        <label className={label}>
          Language
          <select
            value={language}
            onChange={(e) => setLanguage(e.target.value as Lang)}
            disabled={loading}
            className="field mt-1 text-base text-ink"
          >
            <option value="en">English</option>
            <option value="ne">नेपाली</option>
            <option value="bilingual">Both</option>
          </select>
        </label>
      </div>

      <button onClick={generate} disabled={loading} className="btn btn-ink mt-3 w-full">
        {loading ? `Writing the brief... ${elapsed}s` : brief ? "Write it again" : "Write a brief"}
      </button>
      {loading && (
        <p className="mt-2 text-sm text-ink-soft">This can take 10 to 30 seconds when the AI service is busy.</p>
      )}

      {error && (
        <p role="alert" className="mt-3 rounded-md bg-alarm-wash px-3 py-2 text-alarm">
          {error}
        </p>
      )}

      {brief && (
        <div className="enter-deeper mt-6 space-y-6">
          <p className="whitespace-pre-line text-lg leading-snug">{brief.risk_summary}</p>

          <div>
            <h3 className="heading">Do these first</h3>
            <ol>
              {brief.immediate_actions.map((a) => (
                <li
                  key={a.priority + a.action}
                  className="grid grid-cols-[1.25rem_1fr] gap-x-2 border-b border-line py-3 last:border-0"
                >
                  <span className="font-semibold tabular-nums">{a.priority}</span>
                  <div>
                    <p className="whitespace-pre-line font-medium leading-snug">{a.action}</p>
                    <p className="mt-0.5 whitespace-pre-line text-[15px] leading-snug text-ink-soft">{a.rationale}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>

          {brief.nearest_safe_zones_or_protocols.length > 0 && (
            <div>
              <h3 className="heading">Safe places and procedures</h3>
              <ul className="mt-1 list-disc space-y-1 pl-5">
                {brief.nearest_safe_zones_or_protocols.map((p, i) => (
                  <li key={i} className="whitespace-pre-line">{p}</li>
                ))}
              </ul>
            </div>
          )}

          {brief.data_gaps.length > 0 && (
            <div className="rounded-md bg-caution-wash px-3 py-2.5 text-sm">
              <h3 className="font-semibold">What this brief is missing</h3>
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {brief.data_gaps.map((g, i) => (
                  <li key={i}>{g}</li>
                ))}
              </ul>
            </div>
          )}

          <div className="text-sm text-ink-soft">
            <h3 className="font-semibold text-ink">Sources</h3>
            {brief.citations.length > 0 ? (
              <ul className="mt-1 list-disc space-y-0.5 pl-5">
                {brief.citations.map((c, i) => (
                  <li key={i}>
                    {c.source_title}
                    {c.section_ref ? `, section ${c.section_ref}` : ""}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="mt-1">No guidance documents were cited.</p>
            )}
            <p className="mt-2">Rainfall based on data from Open-Meteo or MET Norway, when available.</p>
            <p className="mt-2 whitespace-pre-line">{brief.disclaimer}</p>
          </div>
        </div>
      )}
    </section>
  );
}
