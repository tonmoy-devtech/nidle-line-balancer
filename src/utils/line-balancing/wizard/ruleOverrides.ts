// ─── Per-run provisional rules (wizard step 3, engine 1.1.0) ────────────────
// The provisional rules are still awaiting business confirmation, so a user may
// adjust them for one run. The numbers are kept exactly as typed, validated
// here, and the resolved rules go both to AI Suggest (OptimizerInput.rules) and
// into the new layout document, so the board evaluates the layout with the
// same rules it was generated with. Assembly part names are not editable here:
// they wait for the business (Phase 5).
import { DEFAULT_PROVISIONAL_RULES, resolveRules } from "../optimizer/provisionalRules.ts";
import type { ProvisionalRules } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

export type NumericRuleField = "minSkillPerformance" | "maxOperationsPerWorkstation" | "maxPartsPerWorkstation" | "bestFitAllowedOutputLoss" | "manpowerTolerance" | "mergedWorkstationMaxGap";
export type FlagRuleField = "enforceTraining" | "allowMissingSkill";

export const NUMERIC_RULE_FIELDS: readonly NumericRuleField[] = ["minSkillPerformance", "maxOperationsPerWorkstation", "maxPartsPerWorkstation", "bestFitAllowedOutputLoss", "manpowerTolerance", "mergedWorkstationMaxGap"];
export const FLAG_RULE_FIELDS: readonly FlagRuleField[] = ["enforceTraining", "allowMissingSkill"];

export interface RuleOverrides {
  /** Typed text of changed numeric rules only (missing = default). */
  text: Partial<Record<NumericRuleField, string>>;
  /** Changed flags only (missing = default). */
  flags: Partial<Record<FlagRuleField, boolean>>;
}

export const emptyRuleOverrides = (): RuleOverrides => ({ text: {}, flags: {} });

/**
 * Manpower allowance: typed as a PERCENT beside Planned MP (5 = ± 5 %), stored
 * in the rules as a share (0.05) like every other tolerance. Display only.
 */
export const MANPOWER_ALLOWANCE_MAX_PCT = 50;
const shareToPercentText = (share: number): string => String(+(share * 100).toFixed(6));

export const defaultRuleText = (field: NumericRuleField): string =>
  field === "manpowerTolerance"
    ? shareToPercentText(DEFAULT_PROVISIONAL_RULES.manpowerTolerance ?? 0)
    : String(DEFAULT_PROVISIONAL_RULES[field]);
export const defaultRuleFlag = (field: FlagRuleField): boolean => DEFAULT_PROVISIONAL_RULES[field] ?? false;

/** One typed numeric rule → value, or an error. Never rounds or clamps. */
export function checkRuleField(field: NumericRuleField, text: string): { ok: true; value: number } | { ok: false; error: string } {
  const t = text.trim();
  const n = t === "" ? Number.NaN : Number(t);
  switch (field) {
    case "minSkillPerformance":
      if (!(Number.isFinite(n) && n >= 0 && n <= 1.5)) return { ok: false, error: "Minimum skill is a ratio from 0 to 1.5 (0.70 = 70 % of standard)." };
      return { ok: true, value: n };
    case "maxOperationsPerWorkstation":
    case "maxPartsPerWorkstation":
    case "mergedWorkstationMaxGap":
      if (!(Number.isInteger(n) && n >= 1 && n <= 20)) return { ok: false, error: "A whole number from 1 to 20." };
      return { ok: true, value: n };
    case "bestFitAllowedOutputLoss":
      if (!(Number.isFinite(n) && n >= 0 && n < 1)) return { ok: false, error: "A share from 0 to below 1 (0.05 = 5 %)." };
      return { ok: true, value: n };
    case "manpowerTolerance":
      // Typed in percent (5 = ± 5 %); the rule keeps the share (0.05).
      if (!(Number.isFinite(n) && n >= 0 && n <= MANPOWER_ALLOWANCE_MAX_PCT)) {
        return { ok: false, error: `Manpower allowance is a percentage from 0 to ${MANPOWER_ALLOWANCE_MAX_PCT} (5 = ± 5 % around Planned MP).` };
      }
      return { ok: true, value: n / 100 };
  }
}

export interface RulesValidation {
  rules: ProvisionalRules;
  errors: Partial<Record<NumericRuleField, string>>;
  /** True when any rule differs from the defaults. */
  changed: boolean;
}

/** The rules for this run. With errors, `rules` holds the defaults for the invalid fields (the run is blocked anyway). */
export function resolveRuleOverrides(o: RuleOverrides): RulesValidation {
  const errors: Partial<Record<NumericRuleField, string>> = {};
  const patch: Partial<ProvisionalRules> = {};
  for (const field of NUMERIC_RULE_FIELDS) {
    const text = o.text[field];
    if (text === undefined) continue;
    const r = checkRuleField(field, text);
    if (r.ok) patch[field] = r.value;
    else errors[field] = r.error;
  }
  for (const field of FLAG_RULE_FIELDS) {
    const v = o.flags[field];
    if (v !== undefined) patch[field] = v;
  }
  const rules = resolveRules(patch);
  const changed = [...NUMERIC_RULE_FIELDS, ...FLAG_RULE_FIELDS].some((f) => rules[f] !== DEFAULT_PROVISIONAL_RULES[f]);
  return { rules, errors, changed };
}

/** Reducer helper: typing the default value back removes the override. */
export function setRuleText(o: RuleOverrides, field: NumericRuleField, text: string): RuleOverrides {
  const next = { ...o.text };
  if (text.trim() === defaultRuleText(field)) delete next[field];
  else next[field] = text;
  return { ...o, text: next };
}

/**
 * "Defaults" in Advanced: rules used. The manpower allowance is edited beside
 * Planned MP, not in Advanced, so resetting the advanced rules keeps it.
 */
export function resetAdvancedRules(o: RuleOverrides): RuleOverrides {
  const allowance = o.text.manpowerTolerance;
  return allowance === undefined ? emptyRuleOverrides() : { text: { manpowerTolerance: allowance }, flags: {} };
}

export function setRuleFlag(o: RuleOverrides, field: FlagRuleField, value: boolean): RuleOverrides {
  const next = { ...o.flags };
  if (value === defaultRuleFlag(field)) delete next[field];
  else next[field] = value;
  return { ...o, flags: next };
}
