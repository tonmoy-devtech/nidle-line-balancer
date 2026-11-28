// ─── Wizard → draft v1 (Phase 4c §10) ───────────────────────────────────────
// Builds the Phase 4b document for "Open on board" or a manual start, from the
// SAME optimizer input the alternatives were computed from (so the stored
// snapshot is exactly what was optimized). Pure: ids and time are passed in.
import { contextFor, documentFromAlternative, newDocument, type NewDocumentParams } from "../layoutDocumentFactory.ts";
import { evaluateDocument } from "../evaluationContext.ts";
import { describeOverrides } from "./resourceOverrides.ts";
import { manualLayout, type ManualKind } from "./manualStart.ts";
import { nameError, type WizardDerived, type WizardState } from "./wizardState.ts";
import type { LineBalancingDataset } from "../../../types/pre-production/lineBalancingData.types.ts";
import type { LayoutAlternative } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";
import type { LayoutDocument } from "../../../types/pre-production/lineBalancingUi.types.ts";

export type WizardSource = { kind: "alternative"; alternative: LayoutAlternative } | { kind: "manual"; manualKind: ManualKind };

export function buildWizardDocument(args: {
  dataset: LineBalancingDataset;
  state: WizardState;
  derived: WizardDerived;
  source: WizardSource;
  ids: { layoutId: string; versionId: string };
  at: string;
}): { ok: true; doc: LayoutDocument } | { ok: false; reason: string } {
  const { dataset, state, derived, source } = args;
  const style = dataset.styles.find((s) => s.id === state.styleId);
  if (!style || !state.lineId) return { ok: false, reason: "Choose a style and a line first." };
  const nameProblem = nameError(state);
  if (nameProblem) return { ok: false, reason: nameProblem };
  if (!derived.input || !derived.masterInput) return { ok: false, reason: "Correct the inputs in steps 1–3 first." };

  const overrides = describeOverrides(derived.masterInput, state.overrides);
  const params: NewDocumentParams = {
    ...args.ids,
    at: args.at,
    name: state.name,
    style,
    lineId: state.lineId,
    rules: derived.rules,
    context: contextFor(derived.input),
    ...(overrides.length > 0 ? { creationNote: `Resource overrides for this layout (master data unchanged): ${overrides.join(" ")}` } : {}),
  };

  if (source.kind === "alternative") {
    const alt = source.alternative;
    if (alt.status !== "ok" || !alt.layout) return { ok: false, reason: alt.reason ?? "This alternative has no layout." };
    const doc = documentFromAlternative(alt, params);
    if (!doc) return { ok: false, reason: "This alternative has no layout." };
    // Re-check with the engine; the optimizer only returns feasible layouts, and a mismatch must be visible.
    if (!evaluateDocument(doc).feasible) return { ok: false, reason: "The engine does not judge this alternative feasible with the stored context. It was not saved." };
    return { ok: true, doc };
  }

  const layout = manualLayout(source.manualKind, derived.input, derived.rules);
  if (!layout) return { ok: false, reason: "One operation per workstation needs a flow order, but the operations have a precedence cycle." };
  return { ok: true, doc: newDocument(layout, { kind: "manual", sourceVersionId: null }, params) };
}
