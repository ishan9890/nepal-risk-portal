import { nepaliNumber, NEPAL, wardNumber, type Place } from "@/lib/place";
import Icon from "./icons";

type Props = {
  place: Place;
  /** Codes of the wards in the open palika, in order. */
  wards: string[];
  onGo: (place: Place) => void;
};

/** Where you are, and the way back up. */
export default function PlaceHeader({ place, wards, onGo }: Props) {
  const { path, ward } = place;
  const here = path.at(-1);
  const above = [{ name: "Nepal", place: NEPAL }, ...path.map((c, i) => ({ name: c.name, place: { path: path.slice(0, i + 1), ward: null } }))];
  if (!ward) above.pop();

  const title = ward
    ? { en: `Ward ${wardNumber(ward)}`, ne: `वडा ${nepaliNumber(wardNumber(ward))}` }
    : place.focus
      ? { en: "Kathmandu Valley", ne: "काठमाडौँ उपत्यका" }
      : { en: here?.name ?? "Nepal", ne: here ? here.name_ne : "नेपाल" };

  const index = ward ? wards.indexOf(ward) : -1;
  const step = (by: number, name: "previous" | "next", label: string) => {
    const code = index >= 0 ? wards[index + by] : undefined;
    return (
      <button
        disabled={!code}
        onClick={() => code && onGo({ path, ward: code })}
        aria-label={code ? `${label}: ward ${wardNumber(code)}` : label}
        className="grid h-10 w-10 place-items-center rounded-md border border-white/25 transition-colors hover:bg-white/10 disabled:opacity-35 disabled:hover:bg-transparent"
      >
        <Icon name={name} />
      </button>
    );
  };

  return (
    <header className="on-ink bg-ink px-5 pb-4 pt-3 text-white md:pt-4">
      {above.length > 0 && (
        <nav aria-label="Areas above this one">
          <ol className="-ml-1 mb-1 flex flex-wrap items-center text-[15px] leading-tight text-mist">
            {above.map(({ name, place: to }, i) => (
              <li key={name + i} className="flex items-center">
                <button onClick={() => onGo(to)} className="rounded px-1 py-1 text-left transition-colors hover:text-white hover:underline hover:underline-offset-4">
                  {name}
                </button>
                {i < above.length - 1 && <span aria-hidden="true">/</span>}
              </li>
            ))}
          </ol>
        </nav>
      )}
      <div className="flex items-end justify-between gap-3">
        <h1 className="place-name text-2xl md:text-[1.75rem]">
          {title.en}
          {title.ne && (
            <span lang="ne" className="mt-0.5 block text-[0.72em] font-medium text-mist">
              {title.ne}
            </span>
          )}
        </h1>
        {ward && (
          <div className="flex gap-1.5">
            {step(-1, "previous", "Previous ward")}
            {step(1, "next", "Next ward")}
          </div>
        )}
      </div>
    </header>
  );
}
