import { AlertTriangle, CheckCircle2 } from "lucide-react";
import type { EngineWarning } from "../../../types/pre-production/lineBalancing.types.ts";
import * as ui from "../../common/uiClasses.ts";

/**
 * Precedence result from the engine: "No precedence errors." or the errors,
 * plus any engine notes. (The link counts and flow-order line are not shown.)
 */
export default function PrecedenceView({ warnings }: { warnings: readonly EngineWarning[] }) {
  const errors = warnings.filter((w) => w.severity === "error");
  const others = warnings.filter((w) => w.severity !== "error");
  return (
    <div className="space-y-3 text-sm">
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
