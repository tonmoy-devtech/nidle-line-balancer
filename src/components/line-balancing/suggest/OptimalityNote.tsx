import { optimalityLabel } from "../../../utils/line-balancing/suggestPresentation.ts";
import type { LayoutAlternative } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

const TONE: Record<string, string> = {
  proven: "border-emerald-300 bg-emerald-50 text-emerald-800 dark:border-emerald-500/40 dark:bg-emerald-500/10 dark:text-emerald-300",
  heuristic: "border-amber-300 bg-amber-50 text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300",
  exact: "border-sky-300 bg-sky-50 text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/10 dark:text-sky-300",
  none: "border-gray-300 bg-gray-50 text-gray-700 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-300",
};

/** D13: badge from provenOptimal; the engine's method and note shown verbatim. */
export function OptimalityBadge({ alt }: { alt: LayoutAlternative }) {
  const label = optimalityLabel(alt);
  return <span className={`inline-flex items-center rounded border px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide ${TONE[label.tone]}`}>{label.text}</span>;
}

/**
 * Compact: an optional plain-language `result` (Best Skill Fit: whether the
 * smallest skill margin improved), the engine's one-line `summary`, and the
 * engine's full method and note verbatim behind "How it was computed".
 */
export default function OptimalityNote({ alt, result = null }: { alt: LayoutAlternative; result?: { tone: "ok" | "warn"; text: string } | null }) {
  const { summary, method, note } = alt.optimality;
  return (
    <div className="space-y-1 text-xs text-gray-600 dark:text-gray-300">
      {result && (
        <p className={`rounded px-2 py-1 ${result.tone === "ok"
          ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200"
          : "bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"}`}>
          <span className="font-semibold">Result:</span> {result.text}
        </p>
      )}
      {summary && <p>{summary}</p>}
      <details className="group">
        <summary className="cursor-pointer select-none text-[11px] font-semibold text-[#7367f0] hover:underline">How it was computed</summary>
        <div className="mt-1 space-y-1 text-[11px] text-gray-500 dark:text-gray-400">
          <p><span className="font-semibold">Method:</span> {method}</p>
          <p><span className="font-semibold">Optimality:</span> {note}</p>
        </div>
      </details>
    </div>
  );
}
