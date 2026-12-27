"use client";

import { useState } from "react";
import { HAZARD_LABELS, REPORT_HAZARDS, type AdminReport, type ReportHazard, type ReportStatus } from "@/lib/reports";

type Props = {
  report: AdminReport;
  aiTriage: boolean;
  act: (method: "PATCH" | "DELETE" | "POST", path: string, body?: unknown) => Promise<string | null>;
};

export default function ReportCard({ report, aiTriage, act }: Props) {
  const [hazard, setHazard] = useState<ReportHazard>(report.hazard_type);
  const [summary, setSummary] = useState(report.public_summary ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const path = `/admin/reports/${report.id}`;
  const isPublic = report.status === "verified" || report.status === "resolved";

  async function run(...args: Parameters<Props["act"]>) {
    setBusy(true);
    setError(await act(...args));
    setBusy(false);
  }
  const save = (status: ReportStatus) =>
    run("PATCH", path, { status, hazard_type: hazard, public_summary: summary });

  const button = "rounded px-3 py-1 disabled:opacity-50";
  const plain = `${button} bg-gray-200 hover:bg-gray-300`;
  const noText = summary.trim() === "";

  return (
    <article className="space-y-3 rounded bg-white p-4 text-sm shadow">
      <div className="flex flex-wrap justify-between gap-2">
        <div>
          <div className="font-semibold">{report.area ?? "Unknown area"}</div>
          <div className="text-xs text-gray-600">
            {new Date(report.created_at).toLocaleString("en-GB")} ·{" "}
            <a
              href={`https://www.openstreetmap.org/?mlat=${report.lat}&mlon=${report.lon}#map=17/${report.lat}/${report.lon}`}
              target="_blank"
              rel="noreferrer"
              className="text-blue-700 underline"
            >
              {report.lat.toFixed(5)}, {report.lon.toFixed(5)}
            </a>
          </div>
        </div>
        {report.similar_reports > 0 && (
          <span className="h-fit rounded bg-amber-100 px-2 py-1 text-xs text-amber-900">
            {report.similar_reports} similar within 500 m
          </span>
        )}
      </div>

      <div>
        <div className="text-xs font-semibold text-gray-600">What the visitor wrote (never public)</div>
        <p className="whitespace-pre-line break-words rounded bg-gray-100 p-2">{report.description}</p>
      </div>

      {report.ai_severity && (
        <p className="rounded bg-violet-50 p-2 text-xs text-violet-900">
          AI suggestion: {report.ai_hazard_category ? HAZARD_LABELS[report.ai_hazard_category].en : "unknown"},{" "}
          {report.ai_severity} severity, {Math.round((report.ai_confidence ?? 0) * 100)}% confident.{" "}
          {report.ai_reasoning}
        </p>
      )}

      <label className="block">
        <span className="text-xs font-semibold text-gray-600">Hazard</span>
        <select
          value={hazard}
          onChange={(e) => setHazard(e.target.value as ReportHazard)}
          className="mt-1 block rounded border border-gray-300 bg-white p-1"
        >
          {REPORT_HAZARDS.map((key) => (
            <option key={key} value={key}>
              {HAZARD_LABELS[key].en}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="text-xs font-semibold text-gray-600">
          Text for the public map. Leave out names, phone numbers and house details.
        </span>
        <textarea
          rows={3}
          maxLength={1000}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          className="mt-1 block w-full rounded border border-gray-300 p-2"
        />
      </label>
      {noText && (
        <button type="button" onClick={() => setSummary(report.description)} className="text-xs text-blue-700 underline">
          Start from the visitor&apos;s text
        </button>
      )}

      {error && (
        <p role="alert" className="rounded bg-red-50 p-2 text-red-800">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          disabled={busy || noText}
          onClick={() => save("verified")}
          className={`${button} bg-green-700 text-white hover:bg-green-800`}
        >
          {report.status === "verified" ? "Save changes" : "Publish on the map"}
        </button>
        {isPublic && report.status !== "resolved" && (
          <button disabled={busy || noText} onClick={() => save("resolved")} className={plain}>
            Mark as resolved
          </button>
        )}
        {report.status !== "rejected" && (
          <button disabled={busy} onClick={() => save("rejected")} className={plain}>
            {isPublic ? "Take down" : "Reject"}
          </button>
        )}
        {report.status === "rejected" && (
          <button
            disabled={busy}
            onClick={() => {
              if (window.confirm("Delete this report permanently? This cannot be undone.")) void run("DELETE", path);
            }}
            className={`${button} bg-red-700 text-white hover:bg-red-800`}
          >
            Delete permanently
          </button>
        )}
        {aiTriage && (
          <button
            disabled={busy}
            onClick={() => run("POST", `${path}/triage`)}
            title="Sends the visitor's text to Google Gemini. Check it for personal details first."
            className={plain}
          >
            Suggest with AI
          </button>
        )}
      </div>
    </article>
  );
}
