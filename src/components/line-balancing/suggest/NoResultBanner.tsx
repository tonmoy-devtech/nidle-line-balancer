import { AlertTriangle } from "lucide-react";
import * as ui from "../../common/uiClasses.ts";
import { noResultCauses } from "../../../utils/line-balancing/suggestPresentation.ts";
import type { LayoutAlternative } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

/** Shown when no objective found a layout: each cause and its fix, as the engine stated them. */
export default function NoResultBanner({ alternatives, otherwise }: { alternatives: readonly LayoutAlternative[]; otherwise: string }) {
  if (alternatives.length === 0 || alternatives.some((a) => a.status === "ok")) return null;
  const causes = noResultCauses(alternatives);
  return (
    <div className={ui.notice.error} role="alert">
      <p className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} className="shrink-0" aria-hidden /> No objective found a feasible layout{causes.length > 0 ? ":" : "."}</p>
      {causes.length > 0 && <ul className="mt-1 list-disc space-y-1 pl-6">{causes.map((c) => <li key={c}>{c}</li>)}</ul>}
      <p className="mt-1">{otherwise}</p>
    </div>
  );
}
