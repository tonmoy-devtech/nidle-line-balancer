// ─── Per-layout resource overrides (Phase 4c, decision D8) ──────────────────
// Attendance and machine counts the user changes for THIS layout. Applied to a
// copy of the optimizer input; master data is never touched. Every override is
// described in words for the layout's "created" change-log entry.
import type { OptimizerInput } from "../../../types/pre-production/lineBalancingOptimizer.types.ts";

export interface ResourceOverrides {
  /** operatorId → present (only where it differs from master data). */
  attendance: Record<string, boolean>;
  /** machine type → count (only where it differs from master data). */
  machines: Record<string, number>;
}

export const NO_OVERRIDES: ResourceOverrides = { attendance: {}, machines: {} };

export function hasOverrides(o: ResourceOverrides): boolean {
  return Object.keys(o.attendance).length > 0 || Object.keys(o.machines).length > 0;
}

/** A new input with the overrides applied; `input` is not modified. */
export function applyResourceOverrides(input: OptimizerInput, o: ResourceOverrides): OptimizerInput {
  if (!hasOverrides(o)) return input;
  return {
    ...input,
    operators: input.operators.map((op) => (op.id in o.attendance ? { ...op, trainedOperations: [...op.trainedOperations], present: o.attendance[op.id] as boolean } : op)),
    machineInventory: { ...input.machineInventory, ...o.machines },
  };
}

/** Human-readable list of overrides against the master-data input. */
export function describeOverrides(master: OptimizerInput, o: ResourceOverrides): string[] {
  const lines: string[] = [];
  for (const [id, present] of Object.entries(o.attendance).sort(([a], [b]) => (a < b ? -1 : 1))) {
    const op = master.operators.find((x) => x.id === id);
    lines.push(`${op ? `${op.name} (${id})` : id} marked ${present ? "present" : "absent"} (master data: ${op ? (op.present ? "present" : "absent") : "unknown"}).`);
  }
  for (const [mc, count] of Object.entries(o.machines).sort(([a], [b]) => (a < b ? -1 : 1))) {
    lines.push(`${mc} machines set to ${count} (master data: ${master.machineInventory[mc] ?? 0}).`);
  }
  return lines;
}
