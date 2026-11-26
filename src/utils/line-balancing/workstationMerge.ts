// ─── Operator units & merged workstations (F16, F19) ────────────────────────
// A "unit" is one operator position: a standalone WS, or a merged group of WS
// worked by ONE operator who shares 60 minutes across the members.
// Ported from v3 `wsMergeUtils.ts` with the approved corrections:
//   • merged load is time-weighted, not summed (F19)
//   • a merged group counts as one position (F16)
//   • Av split is exact (no intermediate rounding)

import { MINUTES_PER_HOUR } from "./lineBalancingConstants.ts";
import type { Workstation, WSMergeConfig } from "../../types/pre-production/lineBalancing.types.ts";
import { nonNegativeOrNull, type WarningCollector } from "./lineBalancingValidation.ts";

export interface UnitDefinition {
  id: string;
  kind: "standalone" | "merged";
  wsNos: number[];
}

/**
 * Groups workstations into operator units using the merge configs.
 * Invalid configs never break the calculation — they produce warnings and
 * the affected WS fall back to standalone units.
 */
export function buildUnits(
  workstations: readonly Workstation[],
  mergeConfigs: readonly WSMergeConfig[],
  warnings: WarningCollector,
): UnitDefinition[] {
  const existing = new Set(workstations.map((w) => w.no));
  const merged = new Set<number>();
  const units: UnitDefinition[] = [];

  for (const cfg of mergeConfigs) {
    const members: number[] = [];
    for (const no of cfg.wsIds ?? []) {
      if (!existing.has(no)) {
        warnings.add("UNKNOWN_MERGE_WORKSTATION", "warning",
          `Merge group refers to WS${no}, which does not exist. It is ignored.`, { wsNo: no });
        continue;
      }
      if (merged.has(no) || members.includes(no)) {
        warnings.add("DUPLICATE_MERGE_MEMBER", "warning",
          `WS${no} is listed in more than one merge group. Only its first group is used.`, { wsNo: no });
        continue;
      }
      members.push(no);
    }
    if (members.length < 2) {
      if (members.length === 1) {
        warnings.add("MERGE_TOO_SMALL", "info",
          `Merge group with only WS${members[0]} is treated as a standalone workstation.`, { wsNo: members[0] });
      }
      continue;
    }
    members.sort((a, b) => a - b);
    members.forEach((no) => merged.add(no));
    units.push({ id: `M:${members.join(",")}`, kind: "merged", wsNos: members });
  }

  for (const ws of workstations) {
    if (!merged.has(ws.no)) units.push({ id: `WS:${ws.no}`, kind: "standalone", wsNos: [ws.no] });
  }

  return units.sort((a, b) => (a.wsNos[0] ?? 0) - (b.wsNos[0] ?? 0));
}

/**
 * Exact version of v3 `calculateMergedAvMinutesForGroup`: splits the group's
 * minutes across members by assigned-SMV ratio, or equally when no member has
 * SMV. Σ result = totalMinutes (no rounding — round only for display).
 */
export function splitMergedAvailableMinutes(
  memberSmvs: readonly number[],
  totalMinutes: number = MINUTES_PER_HOUR,
): number[] {
  if (memberSmvs.length === 0) return [];
  const clean = memberSmvs.map((s) => nonNegativeOrNull(s) ?? 0);
  const total = clean.reduce((s, v) => s + v, 0);
  if (total <= 0) return clean.map(() => totalMinutes / clean.length);
  return clean.map((s) => (totalMinutes * s) / total);
}

/**
 * F19 — Merged group load (min/pc) = Σ (member load × member Av) ÷ 60.
 * Members whose load cannot be computed (null) are skipped; returns null when
 * no member load is available.
 */
export function mergedGroupLoad(members: readonly { load: number | null; avMin: number }[]): number | null {
  let weighted = 0;
  let hasLoad = false;
  for (const m of members) {
    if (m.load === null) continue;
    weighted += m.load * m.avMin;
    hasLoad = true;
  }
  return hasLoad ? weighted / MINUTES_PER_HOUR : null;
}
