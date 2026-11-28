// ─── Operation precedence (Phase 2) ─────────────────────────────────────────
// Approved rule: precedence is INFERRED from part + sequence, and the IE can
// override any operation with explicit predecessor numbers in `dep`
// (v3 `OBOperation.dep`, saved as `dependencyInformation`), e.g. "3,5".
//
// Inference:
//   • Preparation (feeder) parts — e.g. Collar, Sleeve: each part is a chain;
//     an op depends on the previous op (by seq) of the same part.
//   • Assembly chain — parts in ASSEMBLY_PART_NAMES (and ops without a part):
//     an op depends on the previous assembly op, plus the latest op of every
//     feeder part that has not yet joined the assembly chain.
//   • Explicit `dep` replaces inference for that op. Feeder ops it lists count
//     as joined.

import { ASSEMBLY_PART_NAMES } from "./lineBalancingConstants.ts";
import type { OBOperation } from "../../types/pre-production/lineBalancing.types.ts";
import type { WarningCollector } from "./lineBalancingValidation.ts";

export type PrecedenceSource = "explicit" | "inferred";

export interface PrecedenceGraph {
  /** seq → predecessor seqs (sorted, unique). */
  predecessors: ReadonlyMap<number, readonly number[]>;
  source: ReadonlyMap<number, PrecedenceSource>;
  /** All ops in a valid flow order, or null when the graph has a cycle. */
  topologicalOrder: number[] | null;
  /** Ops on (or blocked by) a cycle; empty when acyclic. */
  cycleSeqs: number[];
}

export interface ParsedDependency {
  seqs: number[];
  invalidTokens: string[];
}

const EMPTY_DEP_VALUES = new Set(["", "null", "undefined", "-"]);
const ASSEMBLY_CHAIN = "\u0000ASSEMBLY";

/** Parses "3,5" / "3 5" / "3;5". Blank or "null" means no explicit dependency. */
export function parseDependency(dep: string | null | undefined): ParsedDependency {
  const text = (dep ?? "").trim();
  if (EMPTY_DEP_VALUES.has(text.toLowerCase())) return { seqs: [], invalidTokens: [] };
  const seqs: number[] = [];
  const invalidTokens: string[] = [];
  for (const token of text.split(/[\s,;]+/).filter((t) => t.length > 0)) {
    if (/^\d+$/.test(token)) seqs.push(Number(token));
    else invalidTokens.push(token);
  }
  return { seqs: [...new Set(seqs)], invalidTokens };
}

export interface PrecedenceOptions {
  /** PROVISIONAL (Phase 2 assumption 1): part names forming the assembly chain. */
  assemblyPartNames?: ReadonlySet<string>;
}

/** True for assembly-chain parts (and operations without a part). */
export function isAssemblyPart(
  partName: string | null | undefined,
  assemblyPartNames: ReadonlySet<string> = ASSEMBLY_PART_NAMES,
): boolean {
  const name = (partName ?? "").trim().toUpperCase();
  return name === "" || assemblyPartNames.has(name);
}

export function buildPrecedenceGraph(
  ob: readonly OBOperation[],
  warnings: WarningCollector,
  options: PrecedenceOptions = {},
): PrecedenceGraph {
  const assemblyNames = new Set([...(options.assemblyPartNames ?? ASSEMBLY_PART_NAMES)].map((n) => n.trim().toUpperCase()));
  // Unique ops in sequence order (duplicates are reported by computeLayoutMetrics).
  const seen = new Set<number>();
  const ops = [...ob]
    .sort((a, b) => a.seq - b.seq || 0)
    .filter((op) => (seen.has(op.seq) ? false : (seen.add(op.seq), true)));
  const known = new Set(ops.map((op) => op.seq));

  const predecessors = new Map<number, number[]>();
  const source = new Map<number, PrecedenceSource>();
  const lastInChain = new Map<string, number>();
  const pendingFeeders = new Map<string, number>(); // feeder part → latest op not yet joined

  for (const op of ops) {
    const assembly = isAssemblyPart(op.part?.partName, assemblyNames);
    const chain = assembly ? ASSEMBLY_CHAIN : (op.part?.partName ?? "").trim().toUpperCase();

    const parsed = parseDependency(op.dep);
    for (const token of parsed.invalidTokens) {
      warnings.add("INVALID_DEPENDENCY", "error",
        `Operation seq ${op.seq} dependency "${token}" is not a sequence number.`, { seq: op.seq });
    }
    const explicit = parsed.seqs.filter((p) => {
      if (p === op.seq) {
        warnings.add("INVALID_DEPENDENCY", "error", `Operation seq ${op.seq} cannot depend on itself.`, { seq: op.seq });
        return false;
      }
      if (!known.has(p)) {
        warnings.add("INVALID_DEPENDENCY", "error",
          `Operation seq ${op.seq} depends on seq ${p}, which is not in the OB.`, { seq: op.seq });
        return false;
      }
      return true;
    });

    let preds: number[];
    if (explicit.length > 0) {
      preds = explicit;
      source.set(op.seq, "explicit");
      for (const [part, last] of pendingFeeders) if (explicit.includes(last)) pendingFeeders.delete(part);
    } else {
      source.set(op.seq, "inferred");
      preds = [];
      const previous = lastInChain.get(chain);
      if (previous !== undefined) preds.push(previous);
      if (assembly) {
        preds.push(...pendingFeeders.values());
        pendingFeeders.clear();
      }
    }

    predecessors.set(op.seq, [...new Set(preds)].sort((a, b) => a - b));
    lastInChain.set(chain, op.seq);
    if (!assembly) pendingFeeders.set(chain, op.seq);
  }

  // Kahn's algorithm: topological order, or the ops caught in a cycle.
  const indegree = new Map<number, number>();
  const successors = new Map<number, number[]>();
  for (const op of ops) indegree.set(op.seq, 0);
  for (const [seq, preds] of predecessors) {
    indegree.set(seq, preds.length);
    for (const p of preds) successors.set(p, [...(successors.get(p) ?? []), seq]);
  }
  const queue = ops.filter((op) => indegree.get(op.seq) === 0).map((op) => op.seq);
  const order: number[] = [];
  while (queue.length > 0) {
    queue.sort((a, b) => a - b);
    const seq = queue.shift() as number;
    order.push(seq);
    for (const s of successors.get(seq) ?? []) {
      const d = (indegree.get(s) ?? 0) - 1;
      indegree.set(s, d);
      if (d === 0) queue.push(s);
    }
  }
  const cycleSeqs = ops.map((op) => op.seq).filter((seq) => !order.includes(seq));
  if (cycleSeqs.length > 0) {
    warnings.add("PRECEDENCE_CYCLE", "error",
      `Operation dependencies form a cycle (seq ${cycleSeqs.join(", ")}). No valid flow order exists.`,
      { seq: cycleSeqs[0] });
  }

  return { predecessors, source, topologicalOrder: cycleSeqs.length === 0 ? order : null, cycleSeqs };
}
