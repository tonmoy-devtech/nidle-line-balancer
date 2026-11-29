// ─── AI Suggest for a saved layout (Phase 4d-5, plan §5) ────────────────────
// Pure helpers: the optimizer input built from a document's own snapshot (4b
// D2 — master data is not re-read) and the editor's current settings, the
// reasons AI Suggest cannot run, and the counts the Apply dialog shows.
// No formulas: the optimizer and the engine compute everything.
import { canonicalJson } from "../../../services/line-balancing/storage/canonicalJson.ts";
import { checkSettingField, type SettingField } from "../fieldParsing.ts";
import { suggestBlockers } from "../layoutReadiness.ts";
import { buildPrecedenceGraph } from "../precedence.ts";
import { WarningCollector } from "../lineBalancingValidation.ts";
import { replaceLayout, sectionManualSmv } from "../layoutEdits.ts";
import { techDetailCount } from "../techDetails.ts";
import type { LayoutInput } from "../../../types/pre-production/lineBalancing.types.ts";
import type { OptimizationObjective, OptimizerInput } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";
import type { LayoutDocument } from "../../../types/pre-production/lineBalancingUi.types.ts";

export type SavedSuggestDoc = Pick<LayoutDocument, "layout" | "rules" | "context" | "manualSmvReviews">;

const SETTING_FIELDS: readonly SettingField[] = ["plannedMP", "targetOutputPerHour", "targetEfficiencyPct", "balanceTolerancePct", "expectedNptPct"];
const SETTING_LABELS: Record<SettingField, string> = {
  plannedMP: "Planned MP",
  targetOutputPerHour: "Target output",
  targetEfficiencyPct: "Target efficiency",
  balanceTolerancePct: "Balance tolerance",
  expectedNptPct: "Expected NPT",
};

/**
 * The optimizer input for this document, or null when the snapshot has no
 * machine inventory (G8: never assume one). Settings are the editor's current
 * settings (unsaved changes included); support mode is minutes, as in the
 * wizard (4c D11: AI Suggest layouts use minutes). Deep-copied, so the
 * document never shares objects with a run.
 */
export function optimizerInputFromDocument(doc: SavedSuggestDoc): OptimizerInput | null {
  const inventory = doc.context.machineInventory;
  if (inventory === null) return null;
  return structuredClone({
    ob: doc.layout.ob,
    operators: doc.context.operators,
    machineSkills: doc.layout.performance?.machineSkills ?? [],
    operationHistory: doc.layout.performance?.operationHistory ?? [],
    machineInventory: inventory,
    helperMachineTypes: doc.context.helperMachineTypes,
    settings: { ...doc.layout.settings, supportMode: "minutes" },
    rules: doc.rules,
  } satisfies OptimizerInput);
}

/** §5.3: results are valid only for the exact input they were computed from. */
export const optimizerInputKey = (input: OptimizerInput | null): string | null => (input ? canonicalJson(input) : null);

/**
 * Why AI Suggest cannot run on this document (empty = it can). The same
 * conditions as the wizard: D9 reviews, settings the wizard rules reject (E2),
 * precedence errors; plus a snapshot without machine inventory (G8).
 */
export function savedSuggestBlockers(doc: SavedSuggestDoc): string[] {
  const reasons = suggestBlockers(doc).map((b) => b.message);
  const s = doc.layout.settings;
  for (const field of SETTING_FIELDS) {
    const value = s[field];
    const r = checkSettingField(field, value === null ? "" : String(value));
    if (!r.ok) reasons.push(`Settings: ${SETTING_LABELS[field]} ${JSON.stringify(value)} — ${r.error} Correct it in Settings on the board.`);
  }
  if (doc.context.machineInventory === null) {
    reasons.push("This layout's stored data has no machine inventory (for example an imported layout), so AI Suggest cannot know which machines are available. It is not assumed to be unlimited.");
  }
  const collector = new WarningCollector();
  buildPrecedenceGraph(doc.layout.ob, collector, { assemblyPartNames: new Set(doc.rules.assemblyPartNames) });
  const errors = collector.items.filter((w) => w.severity === "error");
  if (errors.length > 0) reasons.push(`The operations have precedence errors: ${errors.map((e) => e.message).join(" ")}`);
  return reasons;
}

/** G6: identifies the workstations a run started from (settings are in the input key). */
export const workstationsKey = (layout: Pick<LayoutInput, "workstations" | "mergeConfigs">): string =>
  canonicalJson({ workstations: layout.workstations, mergeConfigs: layout.mergeConfigs ?? [] });

export interface ApplySummary {
  current: { workstations: number; merged: number; groups: number; manualSmv: number; techDetails: number; supportMode: "minutes" | "pcs"; plannedMP: number };
  next: { workstations: number; merged: number; plannedMP: number | null };
}

/** Counts for the Apply confirmation (plan §5.4); counting only, nothing derived. */
export function applySummary(current: LayoutInput, alternative: LayoutInput): ApplySummary {
  const merged = (l: LayoutInput) => (l.mergeConfigs ?? []).filter((m) => m.wsIds.length > 1).length;
  let manualSmv = 0;
  for (const ws of current.workstations) {
    if (sectionManualSmv(ws.assignOps).state === "set") manualSmv++;
    if (sectionManualSmv(ws.supportOps).state === "set") manualSmv++;
  }
  return {
    current: {
      workstations: current.workstations.length,
      merged: merged(current),
      groups: current.workstations.reduce((n, w) => n + w.groups.assign.length + w.groups.support.length, 0),
      manualSmv,
      techDetails: current.workstations.filter((w) => techDetailCount(w) > 0).length,
      supportMode: current.settings.supportMode,
      plannedMP: current.settings.plannedMP,
    },
    next: { workstations: alternative.workstations.length, merged: merged(alternative), plannedMP: alternative.settings?.plannedMP ?? null },
  };
}

/**
 * Dry run of the apply (the real `replaceLayout` edit on the current layout):
 * null when it would be accepted, else the reason (G7 D9 reviews, different OB).
 */
export function applyRefusal(doc: Pick<LayoutDocument, "layout" | "manualSmvReviews">, alternative: { objective: OptimizationObjective; label: string; layout: LayoutInput | null }): string | null {
  if (!alternative.layout) return "This alternative has no layout.";
  if (doc.manualSmvReviews.length > 0) return "Confirm or replace the Manual SMV values waiting for confirmation (on the board) before applying an alternative.";
  const r = replaceLayout(doc.layout, { objective: alternative.objective, label: alternative.label, layout: alternative.layout });
  return r.ok ? null : r.reason;
}
