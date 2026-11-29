// ─── Merge, Split Av and group-part helpers (Phase 4d-4, D9, F4–F7) ─────────
// Previews built from existing edits + trial engine evaluations. Merging never
// changes Av or operators; Split Av uses the ENGINE's splitMergedAvailableMinutes
// and is applied only when the user confirms.
import { previewEdit, type DropPreview } from "./boardEdits.ts";
import { mergedMembers } from "./operatorCandidates.ts";
import { splitMergedAvailableMinutes } from "../workstationMerge.ts";
import { MINUTES_PER_HOUR } from "../lineBalancingConstants.ts";
import type { LayoutEdit } from "../layoutEdits.ts";
import type { LayoutEvaluation } from "../layoutEvaluation.ts";
import type { LayoutInput, PartInfo, Workstation } from "../../../types/pre-production/lineBalancing.types.ts";
import type { LayoutDocument } from "../../../types/pre-production/lineBalancingUi.types.ts";

type Doc = Pick<LayoutDocument, "layout" | "rules" | "context">;

/** Workstations that can be merged (not already in a merged group), in number order. */
export function unmergedWorkstations(layout: LayoutInput): Workstation[] {
  const merged = new Set((layout.mergeConfigs ?? []).flatMap((c) => c.wsIds));
  return layout.workstations.filter((w) => !merged.has(w.no)).sort((a, b) => a.no - b.no);
}

export interface MergePreview {
  members: Workstation[];
  /** Σ of the members' typed Av — shown, never changed by merging. */
  avTotal: number;
  /** Distinct non-empty operators of the members — shown, never changed. */
  operators: string[];
  edit: LayoutEdit;
  trial: DropPreview;
}

export function mergePreview(doc: Doc, evaluation: LayoutEvaluation, wsIds: readonly string[]): { ok: true; value: MergePreview } | { ok: false; error: string } {
  const members = doc.layout.workstations.filter((w) => wsIds.includes(w.id)).sort((a, b) => a.no - b.no);
  const edit: LayoutEdit = { kind: "mergeWorkstations", wsIds: [...wsIds] };
  const trial = previewEdit(doc, evaluation, edit);
  if (!trial.ok) return { ok: false, error: trial.reason };
  return {
    ok: true,
    value: {
      members,
      avTotal: members.reduce((s, w) => s + w.avMin, 0),
      operators: [...new Set(members.map((w) => w.operator).filter((o) => o !== ""))],
      edit,
      trial,
    },
  };
}

/** v3 definition (scope §10): Σ OB SMV of the operations assigned to the WS. */
export function memberAssignedSmv(layout: LayoutInput, ws: Workstation): number {
  const smv = new Map(layout.ob.map((o) => [o.seq, o.smv]));
  return ws.assignOps.reduce((s, r) => s + (smv.get(r.seq) ?? 0), 0);
}

export interface SplitAvProposal {
  members: { ws: Workstation; assignedSmv: number; current: number; proposed: number }[];
  /** No member has assigned SMV: the engine splits equally. */
  equalSplit: boolean;
  /** Σ proposed (display only; equals 60 within the engine tolerance). */
  proposedTotal: number;
  /** Only members whose value changes; null when nothing changes. */
  edit: LayoutEdit | null;
  trial: DropPreview | null;
}

/** F7 / D9: proposal from the engine helper over 60 minutes; nothing is applied here. */
export function splitAvProposal(doc: Doc, evaluation: LayoutEvaluation, wsId: string): { ok: true; value: SplitAvProposal } | { ok: false; error: string } {
  const members = mergedMembers(doc.layout, wsId);
  if (!members) return { ok: false, error: "This workstation is not in a merged group." };
  const smvs = members.map((w) => memberAssignedSmv(doc.layout, w));
  const proposed = splitMergedAvailableMinutes(smvs, MINUTES_PER_HOUR);
  const rows = members.map((ws, i) => ({ ws, assignedSmv: smvs[i] as number, current: ws.avMin, proposed: proposed[i] as number }));
  const edits: LayoutEdit[] = rows.filter((r) => r.current !== r.proposed).map((r) => ({ kind: "setAvailableMinutes", wsId: r.ws.id, minutes: r.proposed }));
  const edit: LayoutEdit | null = edits.length === 0 ? null : edits.length === 1 ? (edits[0] as LayoutEdit) : { kind: "batch", label: `Split available minutes over WS${members.map((m) => m.no).join(" + WS")}`, edits };
  return { ok: true, value: { members: rows, equalSplit: smvs.every((s) => !(s > 0)), proposedTotal: proposed.reduce((s, v) => s + v, 0), edit, trial: edit ? previewEdit(doc, evaluation, edit) : null } };
}

/** F6: the parts of the chosen operations (from the OB), distinct, with a name. */
export function groupPartOptions(layout: LayoutInput, seqs: readonly number[]): PartInfo[] {
  const out: PartInfo[] = [];
  const seen = new Set<string>();
  for (const op of layout.ob) {
    if (!seqs.includes(op.seq) || !op.part?.partName) continue;
    const key = `${op.part.id ?? ""}|${op.part.partName}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ ...op.part });
  }
  return out;
}
