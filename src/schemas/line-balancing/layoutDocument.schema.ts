// ─── Layout document schema v3 (Phase 4b; v2 in Phase 4d-5; v3 engine 1.1.0) ─
// v2 = v1 + change-log kind "suggestApplied" + optional workstation
// `techDetails`. v3 = v2 + change-log kind "obSmvChanged" + optional
// `rules.allowMissingSkill`. Older records are migrated in memory (storage/migrations.ts).
// Structure only: shapes, types, finite numbers, enums. Business ranges (Av,
// support > Av, NPT …) are the engine's job and appear as warnings.
// Every object is .strict(): unknown fields are rejected and reported, never
// stripped (decision D4). Missing required fields are reported, never
// defaulted. Spec: docs/phase-4/phase-4b-scope.md §2.2.

import { z } from "zod";
import type { LayoutDocument } from "../../types/pre-production/lineBalancingUi.types.ts";

const num = z.number().finite();
const int = z.number().int();
const isoDate = z.string().min(1);
/** Ids are used inside storage keys, so they are restricted to a safe alphabet. */
export const ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const id = z.string().regex(ID_PATTERN, "must be 1–80 characters of A–Z, a–z, 0–9, _ or -");

const partInfo = z.object({ id: num.nullable().optional(), partName: z.string().nullable().optional() }).strict();

const obOperation = z
  .object({
    id: num.optional(),
    breakDownId: num.optional(),
    seq: num,
    operation: z.string(),
    mcType: z.string(),
    smv: num,
    dep: z.string().nullable(),
    isTrainingRequired: z.boolean().optional(),
    part: partInfo.optional(),
  })
  .strict();

const opRef = z
  .object({
    seq: num,
    manualSmv: num,
    groupId: z.string().nullable(),
    supportPcs: num,
    supportMin: num,
    part: partInfo.nullable().optional(),
  })
  .strict();

const wsGroup = z
  .object({
    gid: z.string(),
    seqs: z.array(num),
    groupName: z.string().optional(),
    part: partInfo.nullable().optional(),
  })
  .strict();

/** v3 technical details: 12 optional text fields; unknown keys rejected. */
const techDetails = z
  .object({
    method: z.string().optional(),
    pressureFoot: z.string().optional(),
    feedDog: z.string().optional(),
    needlePlate: z.string().optional(),
    needleSize: z.string().optional(),
    needlePoint: z.string().optional(),
    needleThread: z.string().optional(),
    bobinThread: z.string().optional(),
    directIssuePcs: z.string().optional(),
    pieceFlow: z.string().optional(),
    rpm: z.string().optional(),
    notes: z.string().optional(),
  })
  .strict();

const workstation = z
  .object({
    id: z.string(),
    no: num,
    mcType: z.string(),
    operator: z.string(),
    deviceId: z.string(),
    avMin: num,
    supMin: num,
    assignMin: num.nullable().optional(),
    assignOps: z.array(opRef),
    supportOps: z.array(opRef),
    groups: z.object({ assign: z.array(wsGroup), support: z.array(wsGroup) }).strict(),
    supportPcsTotal: num.optional(),
    techDetails: techDetails.optional(),
  })
  .strict();

const settings = z
  .object({
    plannedMP: num,
    balanceTolerancePct: num,
    targetEfficiencyPct: num,
    targetOutputPerHour: num.nullable(),
    expectedNptPct: num,
    supportMode: z.enum(["minutes", "pcs"]),
  })
  .strict();

const performance = z
  .object({
    operationHistory: z.array(
      z.object({ operatorId: z.string(), seq: num, performance: num, sampleCount: num }).strict(),
    ),
    machineSkills: z.array(z.object({ operatorId: z.string(), mcType: z.string(), performance: num }).strict()),
  })
  .strict();

export const layoutInputSchema = z
  .object({
    ob: z.array(obOperation),
    workstations: z.array(workstation),
    mergeConfigs: z.array(z.object({ id: num.nullable().optional(), wsIds: z.array(num) }).strict()).optional(),
    settings,
    performance: performance.optional(),
    availableOperatorIds: z.array(z.string()).nullable().optional(),
  })
  .strict();

const rules = z
  .object({
    assemblyPartNames: z.array(z.string()),
    enforceTraining: z.boolean(),
    minSkillPerformance: num,
    maxOperationsPerWorkstation: num,
    maxPartsPerWorkstation: num,
    bestFitAllowedOutputLoss: num,
    allowMissingSkill: z.boolean().optional(),
    manpowerTolerance: num.optional(),
    mergedWorkstationMaxGap: num.optional(),
  })
  .strict();

const context = z
  .object({
    machineInventory: z.record(z.string(), num).nullable(),
    helperMachineTypes: z.array(z.string()),
    operators: z.array(
      z.object({ id: z.string(), name: z.string(), present: z.boolean(), trainedOperations: z.array(z.string()) }).strict(),
    ),
  })
  .strict();

const section = z.enum(["assign", "support"]);

const kpiSnapshot = z
  .object({
    feasible: z.boolean(),
    layoutMP: num,
    distinctOperators: num,
    bottleneckWorkload: num.nullable(),
    standardPaceOutput: num.nullable(),
    plannedOutput: num.nullable(),
    predictedOutput: num.nullable(),
    balanceEfficiencyPct: num.nullable(),
    plannedLineEfficiencyPct: num.nullable(),
    predictedLineEfficiencyPct: num.nullable(),
    minuteViolationCount: int,
    metricErrorCount: int,
    constraintErrorCount: int,
  })
  .strict();

export const layoutDocumentSchema = z
  .object({
    schemaVersion: z.literal(3),
    layoutId: id,
    versionId: id,
    versionNo: int.positive(),
    parentVersionId: id.nullable(),
    status: z.enum(["draft", "approved"]),
    revision: int.positive(),
    name: z.string(),
    styleId: z.string(),
    styleLabel: z.string(),
    lineId: z.string(),
    dataSource: z.literal("simulated"),
    origin: z
      .object({
        kind: z.enum(["manual", "maxOutput", "minManpower", "bestSkillFit", "whatIf", "restore", "import", "copy"]),
        sourceVersionId: id.nullable(),
      })
      .strict(),
    layout: layoutInputSchema,
    rules,
    context,
    manualSmvReviews: z.array(
      z
        .object({ wsId: z.string(), section, value: num, confirmedSeqs: z.array(num), currentSeqs: z.array(num) })
        .strict(),
    ),
    changeLog: z.array(
      z
        .object({
          at: isoDate,
          kind: z.enum([
            "created",
            "restored",
            "copied",
            "imported",
            "approved",
            "manualSmvReviewRaised",
            "manualSmvReviewUpdated",
            "manualSmvConfirmed",
            "manualSmvReplaced",
            "manualSmvReviewCleared",
            "manualSmvDropped",
            "suggestApplied",
            "obSmvChanged",
          ]),
          message: z.string(),
          wsId: z.string().nullable(),
          section: section.nullable(),
          value: num.nullable(),
          newValue: num.nullable(),
          seqs: z.array(num).nullable(),
          versionId: id.nullable(),
        })
        .strict(),
    ),
    approval: z
      .object({ by: z.string(), note: z.string(), at: isoDate, engineVersion: z.string(), kpiSnapshot })
      .strict()
      .nullable(),
    createdAt: isoDate,
    updatedAt: isoDate,
  })
  .strict()
  .superRefine((doc, ctx) => {
    // Status and approval must agree; an approved record without its approval is corrupt.
    if (doc.status === "approved" && doc.approval === null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["approval"], message: "an approved version must carry its approval record" });
    }
    if (doc.status === "draft" && doc.approval !== null) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["approval"], message: "a draft must not carry an approval record" });
    }
  });

// Compile-time proof that the schema and the TypeScript type cannot drift apart.
type SchemaDoc = z.infer<typeof layoutDocumentSchema>;
type Assert<T extends true> = T;
type Mutual<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
export type SchemaMatchesType = Assert<Mutual<SchemaDoc, LayoutDocument>>;

/** "layout.workstations[3].avMin: Expected number, received string" */
export function formatZodIssues(error: z.ZodError): string[] {
  return error.issues.map((issue) => {
    const path = issue.path.reduce<string>(
      (acc, part) => (typeof part === "number" ? `${acc}[${part}]` : acc ? `${acc}.${part}` : String(part)),
      "",
    );
    const keys = issue.code === z.ZodIssueCode.unrecognized_keys ? ` (${issue.keys.join(", ")})` : "";
    return `${path || "(root)"}: ${issue.message}${keys}`;
  });
}

export type ValidationResult = { ok: true; doc: LayoutDocument } | { ok: false; issues: string[] };

/**
 * Validates an unknown value as a document of the current schema (v3). On success it returns
 * the INPUT object, not zod's rebuilt copy: zod reorders keys to the schema
 * order, which would change the stored bytes. The schema has no transforms or
 * defaults and is strict, so a value that passes is already exactly a document.
 */
export function validateLayoutDocument(value: unknown): ValidationResult {
  const parsed = layoutDocumentSchema.safeParse(value);
  return parsed.success ? { ok: true, doc: value as LayoutDocument } : { ok: false, issues: formatZodIssues(parsed.error) };
}

/**
 * Values JSON cannot store faithfully: undefined (the key would vanish),
 * NaN / ±Infinity (become null) and -0 (becomes 0). Saving a document that
 * contains one is refused with the path — the value is never converted.
 */
export function findNonJsonValues(value: unknown, path = ""): string[] {
  const here = path || "(root)";
  if (value === undefined) return [`${here}: undefined would be dropped by JSON`];
  if (typeof value === "number") {
    if (!Number.isFinite(value)) return [`${here}: ${String(value)} cannot be stored`];
    if (Object.is(value, -0)) return [`${here}: -0 cannot be stored (JSON writes 0)`];
    return [];
  }
  if (typeof value === "bigint" || typeof value === "function" || typeof value === "symbol") {
    return [`${here}: ${typeof value} cannot be stored`];
  }
  if (Array.isArray(value)) return value.flatMap((v, i) => findNonJsonValues(v, `${path}[${i}]`));
  if (value !== null && typeof value === "object") {
    return Object.entries(value).flatMap(([k, v]) => findNonJsonValues(v, path ? `${path}.${k}` : k));
  }
  return [];
}
