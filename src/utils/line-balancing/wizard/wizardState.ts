// ─── New-layout wizard state (Phase 4c) ─────────────────────────────────────
// Pure reducer + selectors. Settings are kept EXACTLY as typed (strings) and
// validated with the engine's own validators; nothing is corrected or rounded.
// Spec: docs/phase-4/phase-4c-scope.md §5, §10; D8, D9, D10.
import { optimizerInputForStyle } from "../optimizer/optimizerInput.ts";
import { resolveRules } from "../optimizer/provisionalRules.ts";
import { buildPrecedenceGraph, type PrecedenceGraph } from "../precedence.ts";
import { WarningCollector, isFiniteNumber, isPercentBelowHundred, isPositivePercentUpToHundred } from "../lineBalancingValidation.ts";
import { DEFAULT_SETTINGS } from "../lineBalancingConstants.ts";
import { canonicalJson } from "../../../services/line-balancing/storage/canonicalJson.ts";
import { applyResourceOverrides, type ResourceOverrides } from "./resourceOverrides.ts";
import type { EngineWarning, LayoutSettings } from "../../../types/pre-production/lineBalancing.types.ts";
import type { LineBalancingDataset } from "../../../types/pre-production/lineBalancingData.types.ts";
import type { OptimizerInput, ProvisionalRules } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

export type WizardStep = 0 | 1 | 2 | 3;
export const WIZARD_STEPS = ["Style & line", "Operations", "Resources", "Start"] as const;

export type SettingField = "plannedMP" | "targetOutputPerHour" | "targetEfficiencyPct" | "balanceTolerancePct" | "expectedNptPct";
export const SETTING_FIELDS: readonly SettingField[] = ["plannedMP", "targetOutputPerHour", "targetEfficiencyPct", "balanceTolerancePct", "expectedNptPct"];

export interface WizardState {
  step: WizardStep;
  styleId: string | null;
  lineId: string | null;
  name: string;
  nameTouched: boolean;
  /** Exactly as typed. */
  settings: Record<SettingField, string>;
  overrides: ResourceOverrides;
  /** Machine counts exactly as typed (validated separately). */
  machineText: Record<string, string>;
}

const asText = (n: number | null) => (n === null ? "" : String(n));

export function initialWizardState(): WizardState {
  return {
    step: 0,
    styleId: null,
    lineId: null,
    name: "",
    nameTouched: false,
    settings: {
      plannedMP: "", // D9: empty, never prefilled
      targetOutputPerHour: asText(DEFAULT_SETTINGS.targetOutputPerHour),
      targetEfficiencyPct: asText(DEFAULT_SETTINGS.targetEfficiencyPct),
      balanceTolerancePct: asText(DEFAULT_SETTINGS.balanceTolerancePct),
      expectedNptPct: asText(DEFAULT_SETTINGS.expectedNptPct),
    },
    overrides: { attendance: {}, machines: {} },
    machineText: {},
  };
}

export type WizardAction =
  | { type: "goTo"; step: WizardStep }
  | { type: "setStyle"; styleId: string; defaultName: string }
  | { type: "setLine"; lineId: string; defaultName: string }
  | { type: "setName"; name: string }
  | { type: "setSetting"; field: SettingField; text: string }
  | { type: "setAttendance"; operatorId: string; present: boolean; masterPresent: boolean }
  | { type: "setMachineCount"; mcType: string; text: string; masterCount: number }
  | { type: "reset" };

export function wizardReducer(state: WizardState, action: WizardAction): WizardState {
  switch (action.type) {
    case "goTo":
      return { ...state, step: action.step };
    case "setStyle":
      return { ...state, styleId: action.styleId, name: state.nameTouched ? state.name : action.defaultName };
    case "setLine":
      // Machine overrides belong to a line; the UI confirms before discarding them.
      return { ...state, lineId: action.lineId, name: state.nameTouched ? state.name : action.defaultName, overrides: { ...state.overrides, machines: {} }, machineText: {} };
    case "setName":
      return { ...state, name: action.name, nameTouched: true };
    case "setSetting":
      return { ...state, settings: { ...state.settings, [action.field]: action.text } };
    case "setAttendance": {
      const attendance = { ...state.overrides.attendance };
      if (action.present === action.masterPresent) delete attendance[action.operatorId];
      else attendance[action.operatorId] = action.present;
      return { ...state, overrides: { ...state.overrides, attendance } };
    }
    case "setMachineCount": {
      const machineText = { ...state.machineText };
      const machines = { ...state.overrides.machines };
      const parsed = parseWholeNumber(action.text);
      if (action.text.trim() === String(action.masterCount)) {
        delete machineText[action.mcType];
        delete machines[action.mcType];
      } else {
        machineText[action.mcType] = action.text;
        if (parsed !== null && parsed >= 0) machines[action.mcType] = parsed;
        else delete machines[action.mcType];
      }
      return { ...state, machineText, overrides: { ...state.overrides, machines } };
    }
    case "reset":
      return initialWizardState();
  }
}

/** A typed number: "" → empty; otherwise Number(text) (never rounded). */
export function parseNumber(text: string): { empty: true } | { empty: false; value: number } {
  const t = text.trim();
  if (t === "") return { empty: true };
  return { empty: false, value: Number(t) };
}

function parseWholeNumber(text: string): number | null {
  const p = parseNumber(text);
  return !p.empty && Number.isInteger(p.value) ? p.value : null;
}

export interface SettingsValidation {
  settings: LayoutSettings | null;
  errors: Partial<Record<SettingField, string>>;
}

/** Validates the typed settings with the engine's own conditions. Values are never changed. */
export function validateSettings(text: Record<SettingField, string>): SettingsValidation {
  const errors: Partial<Record<SettingField, string>> = {};
  const num = (field: SettingField) => parseNumber(text[field]);

  const mp = num("plannedMP");
  if (mp.empty) errors.plannedMP = "Enter the planned manpower (persons).";
  else if (!isFiniteNumber(mp.value)) errors.plannedMP = "Planned MP must be a number.";
  else if (!Number.isInteger(mp.value) || mp.value < 1) errors.plannedMP = "Planned MP must be a whole number of persons, 1 or more. It is never rounded.";

  const target = num("targetOutputPerHour");
  if (!target.empty && !(isFiniteNumber(target.value) && target.value > 0)) errors.targetOutputPerHour = "Target output must be greater than 0, or left empty.";

  const eff = num("targetEfficiencyPct");
  if (eff.empty || !isPositivePercentUpToHundred(eff.value)) errors.targetEfficiencyPct = "Target efficiency must be more than 0 and at most 100 %.";

  const tol = num("balanceTolerancePct");
  if (tol.empty || !isPercentBelowHundred(tol.value)) errors.balanceTolerancePct = "Balance tolerance must be at least 0 and below 100 %.";

  const npt = num("expectedNptPct");
  if (npt.empty || !isPercentBelowHundred(npt.value)) errors.expectedNptPct = "Expected NPT must be at least 0 and below 100 %.";

  if (Object.keys(errors).length > 0) return { settings: null, errors };
  return {
    settings: {
      plannedMP: (mp as { value: number }).value,
      balanceTolerancePct: (tol as { value: number }).value,
      targetEfficiencyPct: (eff as { value: number }).value,
      targetOutputPerHour: target.empty ? null : target.value,
      expectedNptPct: (npt as { value: number }).value,
      supportMode: DEFAULT_SETTINGS.supportMode, // D11: AI Suggest layouts use minutes mode
    },
    errors,
  };
}

/** Typed machine counts that are not whole numbers ≥ 0. */
export function machineErrors(state: WizardState): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [mc, text] of Object.entries(state.machineText)) {
    const n = parseWholeNumber(text);
    if (n === null || n < 0) out[mc] = "Machine count must be a whole number, 0 or more.";
  }
  return out;
}

export function nameError(state: WizardState): string | null {
  return state.name.trim() === "" ? "Enter a layout name." : null;
}

/** Master-data input for the chosen style / line (no overrides), or null. */
export function masterInput(dataset: LineBalancingDataset, state: WizardState, settings: LayoutSettings): OptimizerInput | null {
  if (!state.styleId || !state.lineId) return null;
  if (!dataset.styles.some((s) => s.id === state.styleId)) return null;
  return optimizerInputForStyle(dataset, state.styleId, state.lineId, settings);
}

export interface WizardDerived {
  settingsValidation: SettingsValidation;
  machineErrors: Record<string, string>;
  /** Master-data input (for override descriptions); null until style, line and settings are valid. */
  masterInput: OptimizerInput | null;
  /** What AI Suggest and the document use. */
  input: OptimizerInput | null;
  /** §7.5: canonical JSON of `input`. */
  inputKey: string | null;
  rules: ProvisionalRules;
  precedence: { graph: PrecedenceGraph; warnings: EngineWarning[]; errors: EngineWarning[] } | null;
  /** Why AI Suggest cannot run (empty = it can). */
  suggestBlockers: string[];
}

export function deriveWizard(dataset: LineBalancingDataset, state: WizardState): WizardDerived {
  const settingsValidation = validateSettings(state.settings);
  const mErrors = machineErrors(state);
  const rules = resolveRules(undefined);
  const style = dataset.styles.find((s) => s.id === state.styleId) ?? null;
  let precedence: WizardDerived["precedence"] = null;
  if (style) {
    const collector = new WarningCollector();
    const graph = buildPrecedenceGraph(style.ob, collector, { assemblyPartNames: new Set(rules.assemblyPartNames) });
    precedence = { graph, warnings: collector.items, errors: collector.items.filter((w) => w.severity === "error") };
  }
  const master = settingsValidation.settings ? masterInput(dataset, state, settingsValidation.settings) : null;
  const input = master && Object.keys(mErrors).length === 0 ? applyResourceOverrides(master, state.overrides) : null;

  const blockers: string[] = [];
  if (!state.styleId) blockers.push("Choose a style (step 1).");
  if (!state.lineId) blockers.push("Choose a line (step 1).");
  if (Object.keys(settingsValidation.errors).length > 0) blockers.push("Correct the settings in step 3.");
  if (Object.keys(mErrors).length > 0) blockers.push("Correct the machine counts in step 3.");
  if (precedence && precedence.errors.length > 0) blockers.push(`The operations have precedence errors (step 2): ${precedence.errors.map((e) => e.message).join(" ")}`);

  return {
    settingsValidation,
    machineErrors: mErrors,
    masterInput: master,
    input,
    inputKey: input ? canonicalJson(input) : null,
    rules,
    precedence,
    suggestBlockers: blockers,
  };
}

/** Steps the user may move to (no skipping past an incomplete step 1). */
export function canEnterStep(state: WizardState, step: WizardStep): boolean {
  if (step === 0) return true;
  return state.styleId !== null && state.lineId !== null;
}
