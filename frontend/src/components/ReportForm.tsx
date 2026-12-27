"use client";

import { useState } from "react";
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
    <aside
      aria-label="Report a hazard"
      className="absolute bottom-0 right-0 z-20 max-h-[60%] w-full overflow-y-auto bg-white p-4 text-sm text-gray-900 shadow-2xl sm:top-0 sm:max-h-none sm:w-96"
    >
      <button
        onClick={onClose}
        aria-label="Close panel"
        className="absolute right-3 top-3 rounded px-2 py-1 text-xl text-gray-600 hover:bg-gray-100"
      >
        ×
      </button>
      <h2 className="pr-8 text-lg font-bold">Report a hazard</h2>
      <p className="text-gray-700">विपद् रिपोर्ट गर्नुहोस्</p>
      <p className="mt-2 rounded bg-red-50 p-2 text-xs text-red-900">
        <strong>This does not alert the emergency services.</strong> In danger, call Police 100, Fire 101 or
        Ambulance 102. / आपतकालमा प्रहरी १००, दमकल १०१ वा एम्बुलेन्स १०२ मा फोन गर्नुहोस्।
      </p>

      {sentFrom ? (
        <div role="status" className="mt-4 space-y-3">
          <p className="rounded bg-green-50 p-3 text-green-900">
            Thank you. Your report from {sentFrom} was received. It appears on the map only if it is approved
            after a review. / धन्यवाद। तपाईंको रिपोर्ट प्राप्त भयो।
          </p>
          <button onClick={onClose} className="rounded bg-blue-600 px-3 py-2 text-white hover:bg-blue-700">
            Back to the map
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="mt-4 space-y-4">
          <div>
            <div className="font-semibold">1. Where is it? / कहाँ?</div>
            <p className="text-xs text-gray-600">
              {pin
                ? "Drag the pin or click the map again to correct it."
                : "Click the map to place a pin. You can zoom in first."}
            </p>
            <button
              type="button"
              onClick={locate}
              disabled={locating}
              className="mt-1 rounded bg-gray-200 px-2 py-1 text-xs hover:bg-gray-300 disabled:opacity-60"
            >
              {locating ? "Finding you..." : "Use my location"}
            </button>
            {pin && (
              <span className="ml-2 text-xs tabular-nums text-gray-600">
                {pin.lat.toFixed(4)}, {pin.lon.toFixed(4)}
              </span>
            )}
          </div>

          <label className="block">
            <span className="font-semibold">2. What is it? / के भयो?</span>
            <select
              required
              value={hazard}
              onChange={(e) => setHazard(e.target.value as ReportHazard)}
              className="mt-1 block w-full rounded border border-gray-300 bg-white p-2"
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
            <span className="font-semibold">3. What do you see? / विवरण</span>
            <textarea
              required
              minLength={MIN_LENGTH}
              maxLength={MAX_LENGTH}
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 block w-full rounded border border-gray-300 p-2"
            />
            <span className="text-xs text-gray-600">
              English or Nepali. Please leave out names, phone numbers and other personal details. /
              कृपया नाम, फोन नम्बर नलेख्नुहोस्।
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
            <p role="alert" className="rounded bg-red-50 p-2 text-red-800">
              {error}
            </p>
          )}
          <button
            type="submit"
            disabled={sending}
            className="w-full rounded bg-blue-600 px-3 py-2 font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
          >
            {sending ? "Sending..." : "Send report / पठाउनुहोस्"}
          </button>
          <p className="text-xs text-gray-600">
            We store the pin, your text and the time, not your name or account. If the report is approved, the
            map shows a reviewed text and the place to about 100 m.
          </p>
        </form>
      )}
    </aside>
  );
}
