import * as ui from "../../common/uiClasses.ts";
import OperationsTable from "../operations/OperationsTable.tsx";
import PrecedenceView from "../operations/PrecedenceView.tsx";
import type { OBOperation } from "../../../types/pre-production/lineBalancing.types.ts";
import type { WizardDerived } from "../../../utils/line-balancing/wizard/wizardState.ts";
import type { StyleSummary } from "../../../services/line-balancing/masterData.service.ts";
import { formatKpi } from "../../../utils/line-balancing/kpiFormat.ts";

interface OperationsStepProps {
  ob: readonly OBOperation[];
  derived: WizardDerived;
  /** The style chosen in step 1, shown at the top so the user knows which OB this is. */
  summary?: StyleSummary | undefined;
  lineName?: string | undefined;
}

export default function OperationsStep({ ob, derived, summary, lineName }: OperationsStepProps) {
  if (!derived.precedence) return null;
  return (
    <div className="space-y-6">
      {summary && (
        <section className={`${ui.card} flex flex-wrap items-center gap-x-6 gap-y-2 px-4 py-3`} aria-label="Selected style">
          <div>
            <p className="text-xs text-gray-500 dark:text-gray-400">Selected style</p>
            <p className="text-base font-semibold text-gray-900 dark:text-gray-100">
              {summary.item} <span className="font-mono text-sm font-normal text-gray-500 dark:text-gray-400">({summary.styleNo})</span>
            </p>
          </div>
          <dl className="flex flex-wrap gap-x-6 gap-y-1 text-sm">
            <div><dt className="text-xs text-gray-500 dark:text-gray-400">Buyer</dt><dd>{summary.buyer}</dd></div>
            {lineName && <div><dt className="text-xs text-gray-500 dark:text-gray-400">Line</dt><dd>{lineName}</dd></div>}
            <div><dt className="text-xs text-gray-500 dark:text-gray-400">Operations</dt><dd className="font-mono">{summary.operationCount}</dd></div>
            <div><dt className="text-xs text-gray-500 dark:text-gray-400">Style SMV</dt><dd className="font-mono">{formatKpi("styleSmv", summary.styleSmv)}</dd></div>
          </dl>
        </section>
      )}
      <section className={ui.card} aria-labelledby="precedence-heading">
        <div className={ui.cardHeader}>
          <h2 id="precedence-heading" className="text-sm font-semibold">Precedence check</h2>
        </div>
        <div className="p-4">
          <PrecedenceView graph={derived.precedence.graph} warnings={derived.precedence.warnings} />
        </div>
      </section>
      <section className={ui.card} aria-labelledby="ob-heading">
        <div className={ui.cardHeader}>
          <h2 id="ob-heading" className="text-sm font-semibold">Operation breakdown{summary ? `: ${summary.item} (${summary.styleNo})` : ""} ({ob.length} operations)</h2>
          <span className="text-xs text-gray-500 dark:text-gray-400">Read-only. The OB comes from the selected style.</span>
        </div>
        <OperationsTable ob={ob} graph={derived.precedence.graph} />
      </section>
    </div>
  );
}
