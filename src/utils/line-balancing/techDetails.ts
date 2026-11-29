// ─── Workstation technical details (Phase 4d-5, D1, schema v2) ──────────────
// The 12 v3 `TechnicalDetails` fields (v3 key spelling, incl. `bobinThread`).
// Text only, stored exactly as typed; no calculation reads them.
import type { TechnicalDetails, Workstation } from "../../types/pre-production/lineBalancing.types.ts";

export type TechDetailKey = keyof TechnicalDetails;

/** Display order and labels. */
export const TECH_DETAIL_FIELDS: readonly { key: TechDetailKey; label: string }[] = [
  { key: "method", label: "Method" },
  { key: "pressureFoot", label: "Pressure foot" },
  { key: "feedDog", label: "Feed dog" },
  { key: "needlePlate", label: "Needle plate" },
  { key: "needleSize", label: "Needle size" },
  { key: "needlePoint", label: "Needle point" },
  { key: "needleThread", label: "Needle thread" },
  { key: "bobinThread", label: "Bobbin thread" },
  { key: "directIssuePcs", label: "Direct issue pcs" },
  { key: "pieceFlow", label: "Piece flow" },
  { key: "rpm", label: "RPM" },
  { key: "notes", label: "Notes" },
];

export const TECH_DETAIL_KEYS: readonly TechDetailKey[] = TECH_DETAIL_FIELDS.map((f) => f.key);

export const isTechDetailKey = (key: unknown): key is TechDetailKey =>
  typeof key === "string" && (TECH_DETAIL_KEYS as readonly string[]).includes(key);

/** Number of fields set on a workstation (0 when it has none). */
export const techDetailCount = (ws: Pick<Workstation, "techDetails">): number =>
  ws.techDetails ? TECH_DETAIL_KEYS.filter((k) => ws.techDetails?.[k] !== undefined).length : 0;
