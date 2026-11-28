// ─── Manual start layouts (Phase 4c, decision D14) ──────────────────────────
// "Blank" and "one operation per workstation". No operator is chosen: an
// automatic assignment would need a rule the plan does not define.
import { buildPrecedenceGraph } from "../precedence.ts";
import { WarningCollector } from "../lineBalancingValidation.ts";
import { DEFAULT_AVAILABLE_MINUTES } from "../lineBalancingConstants.ts";
import { emptyLayoutFor } from "../layoutDocumentFactory.ts";
import type { LayoutInput, Workstation } from "../../../types/pre-production/lineBalancing.types.ts";
import type { OptimizerInput, ProvisionalRules } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

export type ManualKind = "blank" | "onePerWorkstation";

export function blankLayout(input: OptimizerInput): LayoutInput {
  return emptyLayoutFor(input);
}

/** One WS per operation in the engine's flow order; null when the OB has a precedence cycle. */
export function onePerWorkstationLayout(input: OptimizerInput, rules: ProvisionalRules): LayoutInput | null {
  const graph = buildPrecedenceGraph(input.ob, new WarningCollector(), { assemblyPartNames: new Set(rules.assemblyPartNames) });
  if (!graph.topologicalOrder) return null;
  const base = emptyLayoutFor(input);
  const workstations: Workstation[] = graph.topologicalOrder.map((seq, i) => {
    const op = input.ob.find((o) => o.seq === seq);
    return {
      id: `ws-${i + 1}`,
      no: i + 1,
      mcType: op?.mcType ?? "",
      operator: "",
      deviceId: "",
      avMin: DEFAULT_AVAILABLE_MINUTES,
      supMin: 0,
      assignOps: [{ seq, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0 }],
      supportOps: [],
      groups: { assign: [], support: [] },
    };
  });
  return { ...base, workstations };
}

export function manualLayout(kind: ManualKind, input: OptimizerInput, rules: ProvisionalRules): LayoutInput | null {
  return kind === "blank" ? blankLayout(input) : onePerWorkstationLayout(input, rules);
}
