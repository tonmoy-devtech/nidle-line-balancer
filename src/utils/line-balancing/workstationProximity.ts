// ─── Operator proximity (PROVISIONAL flow-order model) ──────────────────────
// Approved 2026-12-15 as a provisional model until real floor-layout data
// exists (docs/ai-suggest-improvement/plan.md §4):
//   • A workstation's line position is the rank of its WS number among the
//     layout's workstations (WS numbers are assumed to follow the line).
//   • In a merged group (one operator), two neighbouring members may be at
//     most `maxGap` positions apart (1 = direct neighbours).
// The same rule applies to a support workstation: it must be within `maxGap`
// positions of the nearest workstation where the supported operation is
// assigned (support work comes from a neighbour, not from across the line).
// Limitations: no coordinates or walking distance; a two-sided or U-shaped
// line (where WS1 may face WS14) is not modelled. One function serves the
// board's constraint check and the optimizer, so both use the same rule.

/** Largest step between neighbouring positions of one group (0 for a single member). */
export function largestPositionStep(positions: readonly number[]): number {
  const sorted = [...new Set(positions)].sort((a, b) => a - b);
  let step = 0;
  for (let i = 1; i < sorted.length; i++) step = Math.max(step, (sorted[i] as number) - (sorted[i - 1] as number));
  return step;
}

/** True when the rule is set (a whole number ≥ 1). Null / undefined = not checked. */
export const proximityRuleActive = (maxGap: number | null | undefined): maxGap is number =>
  typeof maxGap === "number" && Number.isInteger(maxGap) && maxGap >= 1;

export interface ProximityViolation {
  /** WS numbers of the merged group, ascending. */
  wsNos: number[];
  /** Largest step between neighbouring members, in line positions. */
  step: number;
}

export interface SupportProximityViolation {
  seq: number;
  /** The support workstation. */
  wsNo: number;
  /** Nearest workstation where the operation is assigned. */
  nearestAssignedWsNo: number;
  /** Line positions between them. */
  distance: number;
}

/**
 * Support workstations too far from the operation they support: the distance
 * (in line positions = ranks of the WS numbers) from the support WS to the
 * nearest WS where the operation is assigned exceeds `maxGap`. An operation
 * that is only supported (assigned nowhere) is not checked here (the engine
 * reports SUPPORT_ONLY_OPERATION).
 */
export function supportProximityViolations(
  workstations: readonly { no: number; assignOps: readonly { seq: number }[]; supportOps: readonly { seq: number }[] }[],
  maxGap: number,
): SupportProximityViolation[] {
  const rank = new Map([...new Set(workstations.map((w) => w.no))].sort((a, b) => a - b).map((no, i) => [no, i] as const));
  const assignedAt = new Map<number, number[]>();
  for (const w of workstations) for (const r of w.assignOps) assignedAt.set(r.seq, [...(assignedAt.get(r.seq) ?? []), w.no]);
  const out: SupportProximityViolation[] = [];
  for (const w of workstations) {
    for (const seq of new Set(w.supportOps.map((r) => r.seq))) {
      const at = assignedAt.get(seq) ?? [];
      if (at.length === 0) continue;
      const here = rank.get(w.no) as number;
      let nearest = at[0] as number;
      for (const no of at) if (Math.abs((rank.get(no) as number) - here) < Math.abs((rank.get(nearest) as number) - here)) nearest = no;
      const distance = Math.abs((rank.get(nearest) as number) - here);
      if (distance > maxGap) out.push({ seq, wsNo: w.no, nearestAssignedWsNo: nearest, distance });
    }
  }
  return out;
}

/**
 * Merged groups whose members are too far apart on the line. Positions are the
 * ranks of the existing WS numbers; unknown WS numbers are ignored (the engine
 * reports them as UNKNOWN_MERGE_WORKSTATION).
 */
export function mergedGroupProximityViolations(
  merges: readonly { wsIds: readonly number[] }[],
  workstationNumbers: readonly number[],
  maxGap: number,
): ProximityViolation[] {
  const rank = new Map([...new Set(workstationNumbers)].sort((a, b) => a - b).map((no, i) => [no, i] as const));
  const out: ProximityViolation[] = [];
  for (const m of merges) {
    const wsNos = [...new Set(m.wsIds)].filter((no) => rank.has(no)).sort((a, b) => a - b);
    if (wsNos.length < 2) continue;
    const step = largestPositionStep(wsNos.map((no) => rank.get(no) as number));
    if (step > maxGap) out.push({ wsNos, step });
  }
  return out;
}
