import { groupExplanations } from "../../../utils/line-balancing/suggestPresentation.ts";
import type { Explanation } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

/** Rule-based explanations from the engine, grouped by scope; never rewritten. */
export default function ExplanationList({ explanations }: { explanations: readonly Explanation[] }) {
  const groups = groupExplanations(explanations);
  if (groups.length === 0) return <p className="text-sm text-gray-500 dark:text-gray-400">No explanations for this alternative.</p>;
  return (
    <div className="space-y-2">
      {groups.map((g) => (
        <details key={g.scope} open={g.scope === "layout" || g.scope === "diagnosis"} className="rounded-md border border-gray-200 dark:border-gray-700">
          <summary className="cursor-pointer px-3 py-2 text-sm font-semibold">{g.title} <span className="font-normal text-gray-500">({g.items.length})</span></summary>
          <ul className="space-y-1 border-t border-gray-100 px-3 py-2 text-sm dark:border-gray-800">
            {g.items.map((e, i) => (
              <li key={i} className="flex gap-2">
                <span className="min-w-0 flex-1">{e.text}</span>
                {!e.quantified && (
                  <span className="h-fit shrink-0 rounded border border-gray-300 px-1.5 py-0.5 text-[10px] font-semibold uppercase text-gray-600 dark:border-gray-600 dark:text-gray-300" title="This statement carries no number computed by the engine.">
                    Unquantified
                  </span>
                )}
              </li>
            ))}
          </ul>
        </details>
      ))}
    </div>
  );
}
