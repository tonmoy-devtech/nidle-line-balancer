// Shared Phase 4b fixtures: deterministic ids/clock, documents for all 5
// styles × 3 alternatives, and a hand-built document that uses every feature.
import { LINE_BALANCING_DATASET as D } from "../../../../static-data/line-balancing/index.ts";
import { generateAlternatives } from "../../optimizer/objectives.ts";
import { optimizerInputForStyle } from "../../optimizer/optimizerInput.ts";
import { DEFAULT_PROVISIONAL_RULES, resolveRules } from "../../optimizer/provisionalRules.ts";
import { contextFor, documentFromAlternative, newDocument } from "../../layoutDocumentFactory.ts";
import { evaluateDocument } from "../../evaluationContext.ts";
import { createMemoryStore, type MemoryStore, type MemoryStoreOptions } from "../../../../services/line-balancing/storage/keyValueStore.ts";
import { LocalLayoutRepository, type LocalRepositoryOptions } from "../../../../services/line-balancing/storage/localLayoutRepository.ts";
import { createLayoutDocumentCore } from "../../../../services/line-balancing/layoutDocument.service.ts";
import type { LayoutInput } from "../../../../types/pre-production/lineBalancing.types.ts";
import type { LayoutAlternative, OptimizerInput } from "../../../../types/pre-production/lineBalancingOptimizer.types.ts";
import type { LayoutDocument } from "../../../../types/pre-production/lineBalancingUi.types.ts";

export function sequence(prefix = "id") {
  let n = 0;
  return () => `${prefix}-${String(++n).padStart(6, "0")}`;
}

export function fakeClock(start = Date.UTC(2026, 10, 28, 8, 0, 0)) {
  let t = start;
  return () => new Date((t += 1000)).toISOString();
}

export const T0 = "2026-11-28T08:00:00.000Z";

export function deepFreeze<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const v of Object.values(value)) deepFreeze(v);
  }
  return value;
}

export function setup(initial: Record<string, string> = {}, storeOptions: MemoryStoreOptions = {}, repoOptions: LocalRepositoryOptions = {}) {
  const store: MemoryStore = createMemoryStore(initial, storeOptions);
  const repo = new LocalLayoutRepository(store, repoOptions);
  const core = createLayoutDocumentCore({ repo, clock: fakeClock(), newId: sequence("gen") });
  return { store, repo, core };
}

export interface StyleCase {
  input: OptimizerInput;
  alternatives: LayoutAlternative[];
  docs: LayoutDocument[];
}

let cache: StyleCase[] | null = null;

/** All 5 styles × their AI Suggest alternatives as documents (computed once). */
export function styleCases(): StyleCase[] {
  if (cache) return cache;
  const ids = sequence("alt");
  cache = D.styles.map((style) => {
    const input = optimizerInputForStyle(D, style.id, "L01", {
      plannedMP: style.ob.length, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: 100, expectedNptPct: 5, supportMode: "minutes",
    });
    const alternatives = generateAlternatives(input);
    const rules = resolveRules(input.rules);
    const docs = alternatives
      .map((alt) => documentFromAlternative(alt, { layoutId: ids(), versionId: ids(), at: T0, name: `${style.item} — ${alt.label}`, style, lineId: "L01", rules, context: contextFor(input) }))
      .filter((d): d is LayoutDocument => d !== null);
    return { input, alternatives, docs };
  });
  return cache;
}

export function allDocs(): LayoutDocument[] {
  return styleCases().flatMap((c) => c.docs);
}

/** A first feasible alternative document (for approval tests). */
export function feasibleDoc(): LayoutDocument {
  const doc = allDocs().find((d) => evaluateDocument(d).feasible);
  if (!doc) throw new Error("no feasible alternative in the dataset");
  return structuredClone(doc);
}

/** A layout that uses every stored feature. */
export function allFeaturesLayout(): LayoutInput {
  return {
    ob: [
      { seq: 1, operation: "Shoulder Join", mcType: "OVL", smv: 0.3, dep: null, part: { id: 1, partName: "Front" } },
      { seq: 2, operation: "Side Seam", mcType: "OVL", smv: 0.6, dep: "1", part: { id: 2, partName: "Assembly" } },
      { seq: 3, operation: "Sleeve Hem", mcType: "FL", smv: 0.25, dep: null, isTrainingRequired: true },
      { seq: 4, operation: "Label", mcType: "SNLS", smv: 0.1, dep: null, isTrainingRequired: false },
      { id: 55, breakDownId: 9, seq: 5, operation: "Care Label", mcType: "SNLS", smv: 0.15, dep: "4", part: { id: null, partName: null } },
      { seq: 6, operation: "Trim", mcType: "HELPER", smv: 0.2, dep: null },
      { seq: 7, operation: "Fold", mcType: "HELPER", smv: 0.2, dep: null },
    ],
    workstations: [
      { id: "ws-1", no: 1, mcType: "OVL", operator: "E001", deviceId: "D-1", avMin: 60, supMin: 0,
        assignOps: [{ seq: 1, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0, part: { id: 1, partName: "Front" } }], supportOps: [], groups: { assign: [], support: [] } },
      { id: "ws-2", no: 2, mcType: "OVL", operator: "E002", deviceId: "", avMin: 60, supMin: 0, assignMin: null,
        assignOps: [{ seq: 2, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0, part: null }], supportOps: [], groups: { assign: [], support: [] } },
      { id: "ws-3", no: 3, mcType: "OVL", operator: "E003", deviceId: "D-3", avMin: 60, supMin: 0, assignMin: 50,
        assignOps: [{ seq: 2, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0 }], supportOps: [], groups: { assign: [], support: [] } },
      { id: "ws-4", no: 4, mcType: "FL", operator: "", deviceId: "", avMin: 60, supMin: 0,
        assignOps: [{ seq: 3, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0 }],
        supportOps: [{ seq: 5, manualSmv: 0, groupId: null, supportPcs: 40, supportMin: 15 }], groups: { assign: [], support: [] } },
      { id: "ws-5", no: 5, mcType: "SNLS", operator: "E005", deviceId: "D-5", avMin: 60, supMin: 0,
        assignOps: [
          { seq: 4, manualSmv: 0.2, groupId: "g-1", supportPcs: 0, supportMin: 0 },
          { seq: 5, manualSmv: 0.2, groupId: "g-1", supportPcs: 0, supportMin: 0 },
        ],
        supportOps: [], groups: { assign: [{ gid: "g-1", seqs: [4, 5], groupName: "Labels", part: null }], support: [] } },
      { id: "ws-6", no: 6, mcType: "HELPER", operator: "E006", deviceId: "", avMin: 30, supMin: 0,
        assignOps: [{ seq: 6, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0 }], supportOps: [], groups: { assign: [], support: [] } },
      { id: "ws-7", no: 7, mcType: "HELPER", operator: "E006", deviceId: "", avMin: 30, supMin: 0,
        assignOps: [{ seq: 7, manualSmv: 0, groupId: null, supportPcs: 0, supportMin: 0 }], supportOps: [], groups: { assign: [], support: [] } },
      { id: "ws-8", no: 8, mcType: "HELPER", operator: "E008", deviceId: "", avMin: 60, supMin: 70, supportPcsTotal: 12,
        assignOps: [],
        supportOps: [
          { seq: 6, manualSmv: 0.3, groupId: "g-2", supportPcs: 200, supportMin: 10 },
          { seq: 7, manualSmv: 0.3, groupId: "g-2", supportPcs: 300, supportMin: 12 },
        ],
        groups: { assign: [], support: [{ gid: "g-2", seqs: [6, 7] }] } },
    ],
    mergeConfigs: [{ id: 12, wsIds: [6, 7] }],
    settings: { plannedMP: 8, balanceTolerancePct: 10, targetEfficiencyPct: 85, targetOutputPerHour: null, expectedNptPct: 5, supportMode: "pcs" },
    performance: {
      operationHistory: [{ operatorId: "E002", seq: 2, performance: 1.1, sampleCount: 42 }, { operatorId: "E003", seq: 2, performance: 0.9, sampleCount: 12 }],
      machineSkills: [{ operatorId: "E001", mcType: "OVL", performance: 0.95 }, { operatorId: "E005", mcType: "SNLS", performance: 0.8 }],
    },
    availableOperatorIds: ["E001", "E002", "E003", "E005", "E006", "E008"],
  };
}

export function allFeaturesDoc(ids = { layoutId: "feat-layout", versionId: "feat-v1" }): LayoutDocument {
  return newDocument(allFeaturesLayout(), { kind: "manual", sourceVersionId: null }, {
    ...ids,
    at: T0,
    name: "All features",
    style: { id: "STY-TEST", styleNo: "TEST-01", item: "Test garment" },
    lineId: "L01",
    rules: { ...DEFAULT_PROVISIONAL_RULES, assemblyPartNames: [...DEFAULT_PROVISIONAL_RULES.assemblyPartNames] },
    context: {
      machineInventory: { OVL: 3, FL: 1, SNLS: 1 },
      helperMachineTypes: ["HELPER"],
      operators: [
        { id: "E001", name: "Operator 1", present: true, trainedOperations: [] },
        { id: "E002", name: "Operator 2", present: true, trainedOperations: ["Sleeve Hem"] },
        { id: "E009", name: "Absent", present: false, trainedOperations: [] },
      ],
    },
  });
}
