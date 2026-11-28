import { AlertTriangle, CheckCircle2, GitBranch } from "lucide-react";
import type { EngineWarning } from "../../../types/pre-production/lineBalancing.types.ts";
import type { PrecedenceGraph } from "../../../utils/line-balancing/precedence.ts";
import ProvisionalBadge from "../../common/ProvisionalBadge.tsx";
import * as ui from "../../common/uiClasses.ts";

/** Precedence summary from the engine: explicit vs inferred links, flow order, warnings and errors. */
export default function PrecedenceView({ graph, warnings }: { graph: PrecedenceGraph; warnings: readonly EngineWarning[] }) {
  let explicit = 0;
  let inferred = 0;
  for (const [seq, preds] of graph.predecessors) {
    if (preds.length === 0) continue;
    if (graph.source.get(seq) === "explicit") explicit++;
    else inferred++;
  }
  const errors = warnings.filter((w) => w.severity === "error");
  const others = warnings.filter((w) => w.severity !== "error");
  return (
    <div className="space-y-3 text-sm">
      <div className="flex flex-wrap items-center gap-x-6 gap-y-2">
        <span className="flex items-center gap-2"><GitBranch size={16} className="text-[#7367f0]" aria-hidden /> {explicit} from typed Dep</span>
        <span className="flex items-center gap-2">{inferred} inferred from parts and sequence <ProvisionalBadge title="Precedence inference is a provisional Phase 2 assumption." /></span>
        <span>{graph.topologicalOrder ? "A valid flow order exists." : "No valid flow order (cycle)."}</span>
      </div>
      {errors.length === 0 ? (
        <p className={`flex gap-2 ${ui.notice.ok}`}><CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden /> No precedence errors.</p>
      ) : (
        <div className={ui.notice.error} role="alert">
          <p className="mb-1 flex items-center gap-2 font-semibold"><AlertTriangle size={16} aria-hidden /> Precedence errors: AI Suggest cannot run until they are fixed in the OB</p>
          <ul className="list-disc pl-5">{errors.map((w, i) => <li key={i}>{w.message}</li>)}</ul>
        </div>
      )}
      {others.length > 0 && (
        <div className={ui.notice.warn}>
          <p className="mb-1 font-semibold">Notes from the engine</p>
          <ul className="list-disc pl-5">{others.map((w, i) => <li key={i}>{w.message}</li>)}</ul>
        </div>
      )}
    </div>
  );
}
