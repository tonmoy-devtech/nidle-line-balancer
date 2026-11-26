// ─── Test fixtures: the worked examples from the approved specification ────
import assert from "node:assert/strict";
import type {
  EngineWarning,
  LayoutInput,
  LayoutSettings,
  OBOperation,
  OpRef,
  WarningCode,
  Workstation,
} from "../../../types/pre-production/lineBalancing.types.ts";

/** Floating-point tolerance for expected values derived by hand. */
export const TOL = 1e-9;

export function assertClose(actual: number | null | undefined, expected: number, message?: string, tol = TOL): void {
  assert.ok(actual !== null && actual !== undefined, `${message ?? "value"}: expected ${expected}, got ${String(actual)}`);
  assert.ok(
    Math.abs(actual - expected) <= tol,
    `${message ?? "value"}: expected ${expected}, got ${actual} (diff ${Math.abs(actual - expected)})`,
  );
}

export function hasWarning(warnings: readonly EngineWarning[], code: WarningCode, match: Partial<EngineWarning> = {}): boolean {
  return warnings.some((w) =>
    w.code === code &&
    (match.seq === undefined || w.seq === match.seq) &&
    (match.wsNo === undefined || w.wsNo === match.wsNo) &&
    (match.operatorId === undefined || w.operatorId === match.operatorId));
}

export function codes(warnings: readonly EngineWarning[]): WarningCode[] {
  return warnings.map((w) => w.code);
}

export function op(seq: number, operation: string, mcType: string, smv: number): OBOperation {
  return { seq, operation, mcType, smv, dep: null };
}

export function ref(seq: number, extra: Partial<OpRef> = {}): OpRef {
  return { seq, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0, ...extra };
}

export interface WsOptions {
  assign?: OpRef[];
  support?: OpRef[];
  avMin?: number;
  supMin?: number;
  operator?: string;
  mcType?: string;
}

export function ws(no: number, opts: WsOptions = {}): Workstation {
  return {
    id: `ws-${no}`,
    no,
    mcType: opts.mcType ?? "",
    operator: opts.operator ?? `OP${no}`,
    deviceId: "",
    avMin: opts.avMin ?? 60,
    supMin: opts.supMin ?? 0,
    assignOps: opts.assign ?? [],
    supportOps: opts.support ?? [],
    groups: { assign: [], support: [] },
  };
}

/** Planned MP 5, tolerance 10 %, Eff 85 %, target 170/hr, NPT 0, minutes mode. */
export const BASE_SETTINGS: LayoutSettings = {
  plannedMP: 5,
  balanceTolerancePct: 10,
  targetEfficiencyPct: 85,
  targetOutputPerHour: 170,
  expectedNptPct: 0,
  supportMode: "minutes",
};

export const BASE_OB: OBOperation[] = [
  op(1, "Shoulder Join", "OVL", 0.3),
  op(2, "Side Seam", "OVL", 0.6),
  op(3, "Sleeve Hem", "FL", 0.25),
  op(4, "Label Attach", "SNLS", 0.1),
  op(5, "Care Label", "SNLS", 0.15),
];

/**
 * The 5-operation example:
 *   WS1 op1 · WS2+WS3 op2 (split) · WS4 op3 · WS5 op4+op5 — every WS Av 60.
 */
export function baseLayout(overrides: Partial<LayoutInput> = {}): LayoutInput {
  return {
    ob: BASE_OB.map((o) => ({ ...o })),
    workstations: [
      ws(1, { assign: [ref(1)], mcType: "OVL" }),
      ws(2, { assign: [ref(2)], mcType: "OVL" }),
      ws(3, { assign: [ref(2)], mcType: "OVL" }),
      ws(4, { assign: [ref(3)], mcType: "FL" }),
      ws(5, { assign: [ref(4), ref(5)], mcType: "SNLS" }),
    ],
    mergeConfigs: [],
    settings: { ...BASE_SETTINGS },
    ...overrides,
  };
}

/** Same layout, with WS4 also supporting op5 (Care Label). */
export function supportLayout(ws4: WsOptions, supportRef: OpRef): LayoutInput {
  const layout = baseLayout();
  layout.workstations[3] = ws(4, { assign: [ref(3)], support: [supportRef], mcType: "FL", ...ws4 });
  return layout;
}

/** Merged example: WS6 (Trim 0.20) + WS7 (Fold 0.20), one operator "Karim", Av 30/30. */
export function mergedLayout(avA = 30, avB = 30): LayoutInput {
  return {
    ob: [op(6, "Trim", "HELPER", 0.2), op(7, "Fold", "HELPER", 0.2)],
    workstations: [
      ws(6, { assign: [ref(6)], avMin: avA, operator: "Karim", mcType: "HELPER" }),
      ws(7, { assign: [ref(7)], avMin: avB, operator: "Karim", mcType: "HELPER" }),
    ],
    mergeConfigs: [{ id: null, wsIds: [6, 7] }],
    settings: { ...BASE_SETTINGS, plannedMP: 1, targetOutputPerHour: null },
  };
}
