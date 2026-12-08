// ─── Typed numeric input (Phase 4c wizard, Phase 4d board) ──────────────────
// Typed text is kept by the caller exactly as typed; these helpers only say
// whether it is a value that may be stored, using the engine's own validators
// for settings (phase-4d-3-plan E2 = the 4c wizard rules). Never rounds,
// clamps or defaults.
import { isFiniteNumber, isPercentBelowHundred, isPositivePercentUpToHundred } from "./lineBalancingValidation.ts";
import { MAX_EXPECTED_NPT_PCT } from "./lineBalancingConstants.ts";

export type Parsed = { ok: true; value: number | null } | { ok: false; error: string };

/**
 * Text → storable number. Empty → null only when `allowEmpty`. NaN, ±Infinity
 * and -0 are refused (JSON cannot store them exactly; Phase 4b rule).
 */
export function parseNumberText(text: string, opts: { allowEmpty?: boolean; label?: string } = {}): Parsed {
  const label = opts.label ?? "Value";
  const t = text.trim();
  if (t === "") return opts.allowEmpty ? { ok: true, value: null } : { ok: false, error: `Enter a number for ${label.toLowerCase()}.` };
  const n = Number(t);
  if (!isFiniteNumber(n)) return { ok: false, error: `${label} must be a number.` };
  if (Object.is(n, -0)) return { ok: false, error: `${label}: -0 cannot be stored; enter 0.` };
  return { ok: true, value: n };
}

/** Highest SMV an operation may be given (min/pc), as in the nidle-react OB table. */
export const MAX_OPERATION_SMV = 100;

/** An OB operation's SMV: more than 0 and at most 100 min/pc. The text itself is never rounded. */
export function parseOperationSmv(text: string): Parsed {
  const r = parseNumberText(text, { label: "SMV" });
  if (!r.ok) return r;
  const n = r.value as number;
  if (n <= 0) return { ok: false, error: "SMV must be more than 0." };
  if (n > MAX_OPERATION_SMV) return { ok: false, error: `SMV cannot be more than ${MAX_OPERATION_SMV}.` };
  return r;
}

export type SettingField = "plannedMP" | "targetOutputPerHour" | "targetEfficiencyPct" | "balanceTolerancePct" | "expectedNptPct";

/** One setting, validated with the engine's conditions. The text itself is never changed. */
export function checkSettingField(field: SettingField, text: string): Parsed {
  const t = text.trim();
  const n = t === "" ? null : Number(t);
  const negZero = n !== null && Object.is(n, -0);
  switch (field) {
    case "plannedMP":
      if (n === null) return { ok: false, error: "Enter the planned manpower (persons)." };
      if (!isFiniteNumber(n)) return { ok: false, error: "Planned MP must be a number." };
      if (!Number.isInteger(n) || n < 1 || negZero) return { ok: false, error: "Planned MP must be a whole number of persons, 1 or more. It is never rounded." };
      return { ok: true, value: n };
    case "targetOutputPerHour":
      if (n === null) return { ok: true, value: null };
      if (!(isFiniteNumber(n) && n > 0)) return { ok: false, error: "Target output must be greater than 0, or left empty." };
      return { ok: true, value: n };
    case "targetEfficiencyPct":
      if (n === null || !isPositivePercentUpToHundred(n)) return { ok: false, error: "Target efficiency must be more than 0 and at most 100 %." };
      return { ok: true, value: n };
    case "balanceTolerancePct":
      if (n === null || !isPercentBelowHundred(n) || negZero) return { ok: false, error: "Balance tolerance must be at least 0 and below 100 %." };
      return { ok: true, value: n };
    case "expectedNptPct":
      if (n === null || !isPercentBelowHundred(n) || n > MAX_EXPECTED_NPT_PCT || negZero) return { ok: false, error: `Expected NPT must be between 0 and ${MAX_EXPECTED_NPT_PCT} %.` };
      return { ok: true, value: n };
  }
}
