"use client";

import Link from "next/link";
import { useCallback, useEffect, useState } from "react";
import { ApiError } from "@/lib/api";
import { request, type AdminReport, type AdminReports, type ReportStatus } from "@/lib/reports";
import ReportCard from "./ReportCard";

// Kept for this browser tab only, and gone when it closes. The token expires after 8 hours.
const TOKEN_KEY = "admin-token";
const PAGE_SIZE = 50;

const TABS: { status: ReportStatus; label: string; empty: string }[] = [
  { status: "pending", label: "To review", empty: "Nothing to review. New reports appear here." },
  { status: "verified", label: "Public", empty: "No published reports." },
  { status: "resolved", label: "Resolved", empty: "No resolved reports." },
  { status: "rejected", label: "Rejected", empty: "No rejected reports." },
];

function messageOf(err: unknown): string {
  return err instanceof TypeError
    ? "Could not reach the server. It may be waking up, which takes about a minute. Please try again."
    : (err as Error).message;
}

function SignIn({ notice, onToken }: { notice: string | null; onToken: (token: string) => void }) {
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    try {
      const { token } = await request<{ token: string }>("POST", "/admin/login", { body: { password } });
      onToken(token);
    } catch (err) {
      setError(messageOf(err));
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="mx-auto mt-[12vh] max-w-sm space-y-4 rounded-lg bg-white p-6">
      <h1 className="place-name text-2xl">Report review</h1>
      {notice && <p className="rounded-md bg-caution-wash px-3 py-2">{notice}</p>}
      {/* Lets password managers save the entry under a name. */}
      <input type="text" name="username" autoComplete="username" value="admin" readOnly hidden />
      <label className="block font-medium">
        Admin password
        <input
          type="password"
          name="password"
          autoComplete="current-password"
          required
          maxLength={200}
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          className="field mt-1 font-normal"
        />
      </label>
      {error && (
        <p role="alert" className="rounded-md bg-alarm-wash px-3 py-2 text-alarm">
          {error}
        </p>
      )}
      <button
        type="submit"
        disabled={busy}
        className="btn btn-ink w-full"
      >
        {busy ? "Signing in..." : "Sign in"}
      </button>
    </form>
  );
}

export default function AdminDashboard() {
  // undefined until the browser's storage has been read
  const [token, setToken] = useState<string | null | undefined>(undefined);
  const [notice, setNotice] = useState<string | null>(null);
  const [status, setStatus] = useState<ReportStatus>("pending");
  const [offset, setOffset] = useState(0);
  const [data, setData] = useState<AdminReports | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [reload, setReload] = useState(0);

  useEffect(() => setToken(sessionStorage.getItem(TOKEN_KEY)), []);

  const signIn = (next: string) => {
    sessionStorage.setItem(TOKEN_KEY, next);
    setNotice(null);
    setToken(next);
  };
  const signOut = useCallback((why: string | null) => {
    sessionStorage.removeItem(TOKEN_KEY);
    setNotice(why);
    setData(null);
    setToken(null);
  }, []);

  /** Every signed-in request. An expired session returns to the sign-in form. */
  const call = useCallback(
    async <T,>(method: "GET" | "POST" | "PATCH" | "DELETE", path: string, body?: unknown, signal?: AbortSignal) => {
      try {
        return await request<T>(method, path, { body, token: token ?? undefined, signal });
      } catch (err) {
        if (err instanceof ApiError && err.status === 401) signOut("Your session has ended. Please sign in again.");
        throw err;
      }
    },
    [token, signOut],
  );

  useEffect(() => {
    if (!token) return;
    const ctrl = new AbortController();
    setError(null);
    call<AdminReports>("GET", `/admin/reports?status=${status}&limit=${PAGE_SIZE}&offset=${offset}`, undefined, ctrl.signal)
      .then(setData)
      .catch((err) => {
        if (!ctrl.signal.aborted) setError(messageOf(err));
      });
    return () => ctrl.abort();
  }, [token, status, offset, reload, call]);

  function openTab(next: ReportStatus) {
    setData((d) => d && { ...d, reports: [] });
    setOffset(0);
    setStatus(next);
  }

  /** Runs one action on a report and returns the error to show on its card, if any. */
  async function act(method: "PATCH" | "DELETE" | "POST", path: string, body?: unknown): Promise<string | null> {
    try {
      await call(method, path, body);
      setReload((n) => n + 1);
      return null;
    } catch (err) {
      return messageOf(err);
    }
  }

  if (token === undefined) return null;
  const tab = TABS.find((t) => t.status === status)!;
  const total = data?.counts[status] ?? 0;

  return (
    <div className="min-h-dvh">
      <header className="on-ink bg-ink-deep text-white">
        <div className="mx-auto flex max-w-3xl items-center justify-between gap-3 px-5 py-2.5">
          <Link href="/" className="rounded text-[17px] font-semibold">
            Nepal Risk Portal
          </Link>
          {token !== null && (
            <button onClick={() => signOut(null)} className="btn !min-h-9 hover:bg-white/10">
              Sign out
            </button>
          )}
        </div>
      </header>
      <main className="px-5 pb-12">
      {token === null ? (
        <SignIn notice={notice} onToken={signIn} />
      ) : (
        <div className="mx-auto max-w-3xl space-y-4">
          <div className="flex items-end justify-between gap-3 pt-7">
            <h1 className="place-name text-[1.75rem]">Report review</h1>
            <button onClick={() => setReload((n) => n + 1)} className="btn btn-line">
              Refresh
            </button>
          </div>

          <nav aria-label="Report status" className="flex gap-5 overflow-x-auto border-b border-[#b4c3c6]">
            {TABS.map((t) => (
              <button
                key={t.status}
                onClick={() => openTab(t.status)}
                aria-current={t.status === status ? "page" : undefined}
                className={`min-h-11 shrink-0 border-b-[3px] transition-colors ${t.status === status ? "border-ink font-semibold" : "border-transparent text-ink-soft hover:text-ink"}`}
              >
                {t.label} <span className="tabular-nums">{data?.counts[t.status] ?? 0}</span>
              </button>
            ))}
          </nav>

          {error && (
            <p role="alert" className="rounded-md bg-alarm-wash px-3 py-2 text-alarm">
              {error}
            </p>
          )}
          {!data && !error && <p className="text-ink-soft">Loading reports...</p>}
          {data && total === 0 && <p className="text-ink-soft">{tab.empty}</p>}

          {data?.reports.map((report: AdminReport) => (
            <ReportCard key={report.id} report={report} aiTriage={data.ai_triage} act={act} />
          ))}

          {total > PAGE_SIZE && (
            <div className="flex items-center gap-3">
              <button disabled={offset === 0} onClick={() => setOffset(offset - PAGE_SIZE)} className="btn btn-line">
                Newer
              </button>
              <span>
                {offset + 1} to {Math.min(offset + PAGE_SIZE, total)} of {total}
              </span>
              <button disabled={offset + PAGE_SIZE >= total} onClick={() => setOffset(offset + PAGE_SIZE)} className="btn btn-line">
                Older
              </button>
            </div>
          )}
        </div>
      )}
      </main>
    </div>
  );
}
