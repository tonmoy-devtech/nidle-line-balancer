// Live evaluation of a layout document through the audited engine (Phase 4b).
// No formulas here: the context is rebuilt from the document's own snapshot
// and the result is exactly evaluateDocument(doc). Recalculates whenever the
// layout, rules or snapshot change (every edit, undo and redo).
import { useMemo } from "react";
import { evaluationContextFor } from "../utils/line-balancing/evaluationContext.ts";
import { evaluateLayout, type LayoutEvaluation } from "../utils/line-balancing/layoutEvaluation.ts";
import type { LayoutDocument } from "../types/pre-production/lineBalancingUi.types.ts";

export function useLiveEvaluation(doc: Pick<LayoutDocument, "layout" | "rules" | "context">): LayoutEvaluation {
  const { layout, rules, context } = doc;
  // machineSkills come from layout.performance, so the context depends on it too.
  const performance = layout.performance;
  const constraintContext = useMemo(() => evaluationContextFor({ layout: { performance }, rules, context }), [rules, context, performance]);
  return useMemo(() => evaluateLayout(layout, constraintContext), [layout, constraintContext]);
}
