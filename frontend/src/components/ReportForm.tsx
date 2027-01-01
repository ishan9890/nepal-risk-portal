"use client";

import { useState } from "react";
import Icon from "./icons";
import { HAZARD_LABELS, REPORT_HAZARDS, request, type Pin, type ReportHazard } from "@/lib/reports";

const MIN_LENGTH = 10;
const MAX_LENGTH = 1000;

type Props = { pin: Pin | null; onPin: (pin: Pin) => void; onClose: () => void };

export default function ReportForm({ pin, onPin, onClose }: Props) {
  const [hazard, setHazard] = useState<ReportHazard | "">("");
  const [description, setDescription] = useState("");
  const [website, setWebsite] = useState("");
  const [locating, setLocating] = useState(false);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sentFrom, setSentFrom] = useState<string | null>(null);

  function locate() {
    if (!navigator.geolocation) {
      setError("This browser cannot share a location. Click the map instead.");
      return;
    }
    setLocating(true);
    setError(null);
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLocating(false);
        onPin({ lat: coords.latitude, lon: coords.longitude });
      },
      () => {
        setLocating(false);
        setError("Could not get your location. Click the map instead.");
      },
      { enableHighAccuracy: true, timeout: 15000 },
    );
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!pin) {
      setError("Click the map to show where it is.");
      return;
    }
    setSending(true);
    setError(null);
    try {
      const { area } = await request<{ area: string }>("POST", "/reports", {
        body: { hazard_type: hazard, description, website, ...pin },
      });
      setSentFrom(area);
    } catch (err) {
      // fetch throws a TypeError when it cannot reach the server
      setError(err instanceof TypeError ? "Could not reach the server. Please try again." : (err as Error).message);
    } finally {
      setSending(false);
    }
  }

  return (
    <section aria-label="Report a hazard" className="flex min-h-0 flex-1 flex-col">
      <header className="on-ink flex items-start justify-between gap-3 bg-ink px-5 pb-4 pt-3 text-white md:pt-4">
        <h1 className="place-name text-2xl md:text-[1.75rem]">
          Report a hazard
          <span lang="ne" className="mt-0.5 block text-[0.72em] font-medium text-mist">
            विपद् रिपोर्ट गर्नुहोस्
          </span>
        </h1>
        <button
          onClick={onClose}
          aria-label="Close the report form"
          className="-mr-2 grid h-10 w-10 shrink-0 place-items-center rounded-md transition-colors hover:bg-white/10"
        >
          <Icon name="close" className="h-5 w-5" />
        </button>
      </header>

      <div className="enter-deeper relative flex-1 overflow-y-auto px-5 pb-6 pt-4">
        <div className="rounded-md bg-alarm-wash px-3 py-2.5 text-[15px] leading-snug text-alarm">
          <p>
            <strong>This does not alert the emergency services.</strong> In danger, call{" "}
            <a href="tel:100" className="underline">Police 100</a>, <a href="tel:101" className="underline">Fire 101</a>{" "}
            or <a href="tel:102" className="underline">Ambulance 102</a>.
          </p>
          <p lang="ne" className="mt-1">
            आपतकालमा प्रहरी १००, दमकल १०१ वा एम्बुलेन्स १०२ मा फोन गर्नुहोस्।
          </p>
        </div>

        {sentFrom ? (
          <div role="status" className="mt-5">
            <p className="text-lg font-medium leading-snug">Thank you. Your report from {sentFrom} was received.</p>
            <p lang="ne" className="mt-1">
              धन्यवाद। तपाईंको रिपोर्ट प्राप्त भयो।
            </p>
            <p className="mt-2 text-ink-soft">It appears on the map only if it is approved after a review.</p>
            <button onClick={onClose} className="btn btn-ink mt-4">
              Back to the map
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="mt-5 space-y-5">
            <div>
              <p className="font-semibold">
                1. Where is it? <span lang="ne" className="font-normal text-ink-soft">कहाँ?</span>
              </p>
              <p className="text-[15px] text-ink-soft">
                {pin
                  ? "Drag the pin or click the map again to correct it."
                  : "Click the map to place a pin. You can zoom in first."}
              </p>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <button type="button" onClick={locate} disabled={locating} className="btn btn-line">
                  <Icon name="locate" />
                  {locating ? "Finding you..." : "Use my location"}
                </button>
                {pin && (
                  <span className="text-sm tabular-nums text-water">
                    Pin at {pin.lat.toFixed(4)}, {pin.lon.toFixed(4)}
                  </span>
                )}
              </div>
            </div>

            <label className="block">
              <span className="font-semibold">
                2. What is it? <span lang="ne" className="font-normal text-ink-soft">के भयो?</span>
              </span>
              <select
                required
                value={hazard}
                onChange={(e) => setHazard(e.target.value as ReportHazard)}
                className="field mt-1.5"
              >
                <option value="" disabled>
                  Choose one
                </option>
                {REPORT_HAZARDS.map((key) => (
                  <option key={key} value={key}>
                    {HAZARD_LABELS[key].en} / {HAZARD_LABELS[key].ne}
                  </option>
                ))}
              </select>
            </label>

            <label className="block">
              <span className="font-semibold">
                3. What do you see? <span lang="ne" className="font-normal text-ink-soft">विवरण</span>
              </span>
              <textarea
                required
                minLength={MIN_LENGTH}
                maxLength={MAX_LENGTH}
                rows={4}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                className="field mt-1.5"
              />
              <span className="mt-1.5 block text-sm text-ink-soft">
                English or Nepali. Please leave out names, phone numbers and other personal details.{" "}
                <span lang="ne">कृपया नाम, फोन नम्बर नलेख्नुहोस्।</span>
              </span>
            </label>

            {/* Hidden from people. Simple bots fill it in, and the API drops those reports. */}
            <div aria-hidden="true" className="absolute -left-[9999px]">
              <label>
                Website
                <input tabIndex={-1} autoComplete="off" value={website} onChange={(e) => setWebsite(e.target.value)} />
              </label>
            </div>

            {error && (
              <p role="alert" className="rounded-md bg-alarm-wash px-3 py-2 text-alarm">
                {error}
              </p>
            )}
            <button type="submit" disabled={sending} className="btn btn-ink w-full">
              {sending ? "Sending..." : "Send report / पठाउनुहोस्"}
            </button>
            <p className="text-sm text-ink-soft">
              We store the pin, your text and the time, not your name or account. If the report is approved, the
              map shows a reviewed text and the place to about 100 m.
            </p>
          </form>
        )}
      </div>
    </section>
  );
}
