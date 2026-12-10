// ─── New-layout wizard state (Phase 4c) ─────────────────────────────────────
// Pure reducer + selectors. Settings are kept EXACTLY as typed (strings) and
// validated with the engine's own validators; nothing is corrected or rounded.
// Spec: docs/phase-4/phase-4c-scope.md §5, §10; D8, D9, D10.
import { optimizerInputForStyle } from "../optimizer/optimizerInput.ts";
import { buildPrecedenceGraph, type PrecedenceGraph } from "../precedence.ts";
import { WarningCollector } from "../lineBalancingValidation.ts";
import { checkSettingField, SETTING_FIELDS, type SettingField } from "../fieldParsing.ts";
import { DEFAULT_SETTINGS } from "../lineBalancingConstants.ts";
import { canonicalJson } from "../../../services/line-balancing/storage/canonicalJson.ts";
import { applyResourceOverrides, type ResourceOverrides } from "./resourceOverrides.ts";
import {
  emptyRuleOverrides,
  resolveRuleOverrides,
  setRuleFlag,
  setRuleText,
  resetAdvancedRules,
  type FlagRuleField,
  type NumericRuleField,
  type RuleOverrides,
  type RulesValidation,
} from "./ruleOverrides.ts";
import type { EngineWarning, LayoutSettings } from "../../../types/pre-production/lineBalancing.types.ts";
import type { LineBalancingDataset } from "../../../types/pre-production/lineBalancingData.types.ts";
import type { OptimizerInput, ProvisionalRules } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

export type WizardStep = 0 | 1 | 2 | 3;
export const WIZARD_STEPS = ["Style & line", "Operations", "Resources", "Start"] as const;

export type { SettingField };
export { SETTING_FIELDS };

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
  /** Per-run provisional rule changes (engine 1.1.0); empty = defaults. */
  ruleOverrides: RuleOverrides;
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
    ruleOverrides: emptyRuleOverrides(),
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
  | { type: "setRuleText"; field: NumericRuleField; text: string }
  | { type: "setRuleFlag"; field: FlagRuleField; value: boolean }
  | { type: "resetRules" }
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
    case "setRuleText":
      return { ...state, ruleOverrides: setRuleText(state.ruleOverrides, action.field, action.text) };
    case "setRuleFlag":
      return { ...state, ruleOverrides: setRuleFlag(state.ruleOverrides, action.field, action.value) };
    case "resetRules":
      return { ...state, ruleOverrides: resetAdvancedRules(state.ruleOverrides) };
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
  const values: Partial<Record<SettingField, number | null>> = {};
  for (const field of SETTING_FIELDS) {
    const r = checkSettingField(field, text[field]);
    if (r.ok) values[field] = r.value;
    else errors[field] = r.error;
  }
  if (Object.keys(errors).length > 0) return { settings: null, errors };
  return {
    settings: {
      plannedMP: values.plannedMP as number,
      balanceTolerancePct: values.balanceTolerancePct as number,
      targetEfficiencyPct: values.targetEfficiencyPct as number,
      targetOutputPerHour: values.targetOutputPerHour ?? null,
      expectedNptPct: values.expectedNptPct as number,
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
  /** Per-run rule validation (errors block AI Suggest and Start). */
  rulesValidation: RulesValidation;
  precedence: { graph: PrecedenceGraph; warnings: EngineWarning[]; errors: EngineWarning[] } | null;
  /** Why AI Suggest cannot run (empty = it can). */
  suggestBlockers: string[];
}

export function deriveWizard(dataset: LineBalancingDataset, state: WizardState): WizardDerived {
  const settingsValidation = validateSettings(state.settings);
  const mErrors = machineErrors(state);
  const rulesValidation = resolveRuleOverrides(state.ruleOverrides ?? emptyRuleOverrides());
  const rules = rulesValidation.rules;
  const ruleErrors = Object.keys(rulesValidation.errors).length > 0;
  const style = dataset.styles.find((s) => s.id === state.styleId) ?? null;
  let precedence: WizardDerived["precedence"] = null;
  if (style) {
    const collector = new WarningCollector();
    const graph = buildPrecedenceGraph(style.ob, collector, { assemblyPartNames: new Set(rules.assemblyPartNames) });
    precedence = { graph, warnings: collector.items, errors: collector.items.filter((w) => w.severity === "error") };
  }
  const master = settingsValidation.settings ? masterInput(dataset, state, settingsValidation.settings) : null;
  // Rules are attached only when changed: with the defaults the input (and its key) is unchanged.
  const resources = master && Object.keys(mErrors).length === 0 && !ruleErrors ? applyResourceOverrides(master, state.overrides) : null;
  const input = resources && rulesValidation.changed ? { ...resources, rules: structuredClone(rules) } : resources;

  const blockers: string[] = [];
  if (!state.styleId) blockers.push("Choose a style (step 1).");
  if (!state.lineId) blockers.push("Choose a line (step 1).");
  if (Object.keys(settingsValidation.errors).length > 0) blockers.push("Correct the settings in step 3.");
  if (Object.keys(mErrors).length > 0) blockers.push("Correct the machine counts in step 3.");
  // The manpower allowance is edited beside Planned MP; every other rule in Advanced: rules used.
  if (rulesValidation.errors.manpowerTolerance) blockers.push("Correct the manpower allowance in step 3 (beside Planned MP).");
  if (Object.keys(rulesValidation.errors).some((f) => f !== "manpowerTolerance")) blockers.push("Correct the rules in step 3 (Rules used).");
  if (precedence && precedence.errors.length > 0) blockers.push(`The operations have precedence errors (step 2): ${precedence.errors.map((e) => e.message).join(" ")}`);

  return {
    settingsValidation,
    machineErrors: mErrors,
    masterInput: master,
    input,
    inputKey: input ? canonicalJson(input) : null,
    rules,
    rulesValidation,
    precedence,
    suggestBlockers: blockers,
  };
}

/** Planned MP is required: the wizard does not continue to Start while it is empty. */
export const plannedMpMissing = (state: WizardState): boolean => state.settings.plannedMP.trim() === "";

/** Steps the user may move to (no skipping past an incomplete step 1). */
export function canEnterStep(state: WizardState, step: WizardStep): boolean {
  if (step === 0) return true;
  return state.styleId !== null && state.lineId !== null;
}
