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
  // Deleting takes a second press
  const [sure, setSure] = useState(false);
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

  const plain = "btn btn-line";
  const noText = summary.trim() === "";

  return (
    <article className="space-y-4 rounded-lg bg-white p-5">
      <div className="flex flex-wrap justify-between gap-2">
        <div>
          <h2 className="heading">{report.area ?? "Unknown area"}</h2>
          <div className="text-sm text-ink-soft">
            {new Date(report.created_at).toLocaleString("en-GB", { dateStyle: "long", timeStyle: "short" })}, at{" "}
            <a
              href={`https://www.openstreetmap.org/?mlat=${report.lat}&mlon=${report.lon}#map=17/${report.lat}/${report.lon}`}
              target="_blank"
              rel="noreferrer"
              className="text-link tabular-nums text-ink"
            >
              {report.lat.toFixed(5)}, {report.lon.toFixed(5)}
            </a>
          </div>
        </div>
        {report.similar_reports > 0 && (
          <span className="h-fit rounded-md bg-caution-wash px-2.5 py-1 text-sm">
            {report.similar_reports} similar within 500 m
          </span>
        )}
      </div>

      <div>
        <div className="mb-1 text-sm text-ink-soft">What the visitor wrote (never public)</div>
        <p className="whitespace-pre-line break-words rounded-md bg-wash px-3 py-2.5">{report.description}</p>
      </div>

      {report.ai_severity && (
        <p className="rounded-md border border-line px-3 py-2 text-sm">
          AI suggestion: {report.ai_hazard_category ? HAZARD_LABELS[report.ai_hazard_category].en : "unknown"},{" "}
          {report.ai_severity} severity, {Math.round((report.ai_confidence ?? 0) * 100)}% confident.{" "}
          {report.ai_reasoning}
        </p>
      )}

      <label className="block">
        <span className="text-sm text-ink-soft">Hazard</span>
        <select
          value={hazard}
          onChange={(e) => setHazard(e.target.value as ReportHazard)}
          className="field mt-1 max-w-64"
        >
          {REPORT_HAZARDS.map((key) => (
            <option key={key} value={key}>
              {HAZARD_LABELS[key].en}
            </option>
          ))}
        </select>
      </label>

      <label className="block">
        <span className="text-sm text-ink-soft">
          Text for the public map. Leave out names, phone numbers and house details.
        </span>
        <textarea
          rows={3}
          maxLength={1000}
          value={summary}
          onChange={(e) => setSummary(e.target.value)}
          className="field mt-1"
        />
      </label>
      {noText && (
        <button type="button" onClick={() => setSummary(report.description)} className="text-link text-sm">
          Start from the visitor&apos;s text
        </button>
      )}

      {error && (
        <p role="alert" className="rounded-md bg-alarm-wash px-3 py-2 text-alarm">
          {error}
        </p>
      )}

      <div className="flex flex-wrap gap-2">
        <button
          disabled={busy || noText}
          onClick={() => save("verified")}
          className="btn btn-ink"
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
            onBlur={() => setSure(false)}
            disabled={busy}
            onClick={() => {
              if (sure) void run("DELETE", path);
              else setSure(true);
            }}
            className="btn bg-alarm text-white hover:bg-[#7f1f26]"
          >
            {sure ? "Delete for good, no undo" : "Delete permanently"}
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
