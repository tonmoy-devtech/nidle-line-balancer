import * as ui from "../../common/uiClasses.ts";
import OperationsTable from "../operations/OperationsTable.tsx";
import PrecedenceView from "../operations/PrecedenceView.tsx";
import type { OBOperation } from "../../../types/pre-production/lineBalancing.types.ts";
import type { WizardDerived } from "../../../utils/line-balancing/wizard/wizardState.ts";

export default function OperationsStep({ ob, derived }: { ob: readonly OBOperation[]; derived: WizardDerived }) {
  if (!derived.precedence) return null;
  return (
    <div className="space-y-6">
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
          <h2 id="ob-heading" className="text-sm font-semibold">Operation breakdown ({ob.length} operations)</h2>
          <span className="text-xs text-gray-500 dark:text-gray-400">Read-only. The OB comes from the selected style.</span>
        </div>
        <OperationsTable ob={ob} graph={derived.precedence.graph} />
      </section>
    </div>
  );
}
