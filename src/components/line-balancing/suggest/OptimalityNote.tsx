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

export default function OptimalityNote({ alt }: { alt: LayoutAlternative }) {
  return (
    <div className="space-y-1 text-xs text-gray-600 dark:text-gray-300">
      <p><span className="font-semibold">Method:</span> {alt.optimality.method}</p>
      <p><span className="font-semibold">Optimality:</span> {alt.optimality.note}</p>
    </div>
  );
}
