// ─── OB SMV vs master data (engine 1.1.0) ───────────────────────────────────
// A layout keeps its own copy of the OB, and the board lets users edit an
// operation's SMV. Before approval the Review page shows every operation whose
// SMV no longer matches the style's master OB, with the logged edit (if any).
// Comparison only: exact equality, nothing is rounded or recalculated.
import type { OBOperation } from "../../types/pre-production/lineBalancing.types.ts";
import type { ChangeLogEntry } from "../../types/pre-production/lineBalancingUi.types.ts";

export interface SmvDifference {
  seq: number;
  operation: string;
  layoutSmv: number;
  masterSmv: number;
  /** The last saved `obSmvChanged` entry for this seq, or null when the change is not in the log (e.g. an imported layout). */
  lastLoggedEdit: ChangeLogEntry | null;
}

export interface MasterSmvComparison {
  /** False when the style is not in master data, so nothing could be compared. */
  styleFound: boolean;
  differences: SmvDifference[];
  /** Layout operations whose seq is not in the master OB. */
  notInMaster: number[];
  /** Master operations missing from the layout's OB. */
  missingFromLayout: number[];
}

export function compareObWithMaster(
  layoutOb: readonly OBOperation[],
  masterOb: readonly OBOperation[] | null,
  changeLog: readonly ChangeLogEntry[] = [],
): MasterSmvComparison {
  if (!masterOb) return { styleFound: false, differences: [], notInMaster: [], missingFromLayout: [] };
  const master = new Map(masterOb.map((o) => [o.seq, o]));
  const inLayout = new Set(layoutOb.map((o) => o.seq));
  const lastEdit = (seq: number) =>
    [...changeLog].reverse().find((e) => e.kind === "obSmvChanged" && e.seqs?.includes(seq)) ?? null;
  const differences: SmvDifference[] = [];
  const notInMaster: number[] = [];
  for (const op of layoutOb) {
    const m = master.get(op.seq);
    if (!m) {
      notInMaster.push(op.seq);
      continue;
    }
    if (!Object.is(m.smv, op.smv)) {
      differences.push({ seq: op.seq, operation: op.operation, layoutSmv: op.smv, masterSmv: m.smv, lastLoggedEdit: lastEdit(op.seq) });
    }
  }
  const missingFromLayout = masterOb.filter((o) => !inLayout.has(o.seq)).map((o) => o.seq);
  return { styleFound: true, differences, notInMaster, missingFromLayout };
}
