import type { Crumb } from "@/lib/admin";

type Props = { path: Crumb[]; onNavigate: (path: Crumb[]) => void };

export default function Breadcrumb({ path, onNavigate }: Props) {
  const steps = [{ code: "", name: "Nepal" }, ...path];

  return (
    <nav aria-label="Breadcrumb">
      <ol className="flex flex-wrap items-center gap-x-1 text-sm">
        {steps.map(({ code, name }, depth) => (
          <li key={code} className="flex items-center gap-1">
            {depth > 0 && (
              <span aria-hidden="true" className="text-gray-400">
                ›
              </span>
            )}
            {depth === steps.length - 1 ? (
              <span aria-current="page" className="font-semibold">
                {name}
              </span>
            ) : (
              <button
                onClick={() => onNavigate(path.slice(0, depth))}
                className="text-blue-700 underline-offset-2 hover:underline"
              >
                {name}
              </button>
            )}
          </li>
        ))}
      </ol>
    </nav>
  );
}
