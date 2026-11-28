// ─── What blocks AI Suggest and approval (Phase 4b) ─────────────────────────
// D9: an unconfirmed Manual SMV blocks both. Approval also needs a feasible
// layout (the plan's 4f rule, enforced by the service from 4b).

import type { LayoutEvaluation } from "./layoutEvaluation.ts";
import type { LayoutDocument } from "../../types/pre-production/lineBalancingUi.types.ts";

export interface BlockingIssue {
  code: "MANUAL_SMV_UNCONFIRMED" | "NOT_FEASIBLE" | "APPROVED";
  message: string;
}

const sectionName = (s: "assign" | "support") => (s === "assign" ? "assigned" : "support");

export function manualSmvBlockers(doc: Pick<LayoutDocument, "manualSmvReviews" | "layout">): BlockingIssue[] {
  return doc.manualSmvReviews.map((r) => {
    const ws = doc.layout.workstations.find((w) => w.id === r.wsId);
    const label = ws ? `WS${ws.no}` : r.wsId;
    return {
      code: "MANUAL_SMV_UNCONFIRMED",
      message: `${label} ${sectionName(r.section)} section: M-SMV ${r.value} was set for operations [${r.confirmedSeqs.join(", ")}] but the section now holds [${r.currentSeqs.join(", ")}]. Confirm the value or enter a new one.`,
    };
  });
}

/** AI Suggest may run on an infeasible layout, but not while an M-SMV is unconfirmed. */
export function suggestBlockers(doc: Pick<LayoutDocument, "manualSmvReviews" | "layout">): BlockingIssue[] {
  return manualSmvBlockers(doc);
}

export function approvalBlockers(doc: Pick<LayoutDocument, "manualSmvReviews" | "layout" | "status">, evaluation: LayoutEvaluation): BlockingIssue[] {
  const issues: BlockingIssue[] = [];
  if (doc.status === "approved") issues.push({ code: "APPROVED", message: "This version is already approved." });
  issues.push(...manualSmvBlockers(doc));
  if (!evaluation.feasible) {
    const errors = [
      ...evaluation.metrics.warnings.filter((w) => w.severity === "error").map((w) => w.message),
      ...evaluation.constraints.warnings.filter((w) => w.severity === "error").map((w) => w.message),
    ];
    issues.push({
      code: "NOT_FEASIBLE",
      message: `The layout is not feasible (${errors.length} error${errors.length === 1 ? "" : "s"}${errors[0] ? `, e.g. ${errors[0]}` : ""}).`,
    });
  }
  return issues;
}
