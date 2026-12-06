import { useEffect, useId, useState } from "react";
import { useBoard } from "./BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { listEdits } from "../../../utils/line-balancing/board/boardEdits.ts";
import { applyPlacementRules } from "../../../utils/line-balancing/board/placementRules.ts";
import type { SectionKind } from "../../../types/pre-production/lineBalancingUi.types.ts";

/**
 * Typed ASN / Sup WS list (v3 parity). Committed on Enter or blur; Escape
 * reverts. Unknown WS numbers are refused with the valid list and the typed
 * text is kept (D8): nothing is created, renumbered or silently dropped.
 * The v3 placement rules (assign ↔ support on one WS, M/C mismatch) refuse
 * the whole list the same way.
 */
export default function AssignListCell({ seq, role, current }: { seq: number; role: SectionKind; current: number[] }) {
  const { doc, editable } = useLayoutEditor();
  const board = useBoard();
  const canonical = current.join(", ");
  const [text, setText] = useState(canonical);
  const [error, setError] = useState<string | null>(null);
  /** The user typed something not yet committed (never overwritten by a document change). */
  const [pending, setPending] = useState(false);
  const errId = useId();
  useEffect(() => {
    if (!pending) setText(canonical);
  }, [canonical, pending]);

  if (!editable) return <span className="font-mono text-xs">{canonical || "—"}</span>;

  const commit = () => {
    const r = listEdits(doc.layout, seq, role, text);
    if (!r.ok) return setError(r.error);
    if (r.edit) {
      const g = applyPlacementRules(doc.layout, r.edit, doc.context.helperMachineTypes);
      if (!g.ok) return setError(g.reason);
    }
    setError(null);
    setPending(false);
    if (r.edit) board.perform(r.edit, r.description);
  };
  return (
    <div>
      <input
        className={`w-24 rounded border px-1.5 py-0.5 font-mono text-xs dark:bg-[#111826] ${error ? "border-rose-400 dark:border-rose-500" : "border-gray-300 dark:border-gray-600"}`}
        value={text}
        placeholder="—"
        aria-label={`${role === "assign" ? "ASN" : "Sup"} workstations of operation ${seq}`}
        aria-invalid={!!error}
        aria-describedby={error ? errId : undefined}
        onBlur={() => {
          if (pending) commit();
        }}
        onChange={(e) => {
          setText(e.target.value);
          setPending(true);
          setError(null);
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.preventDefault();
            commit();
          } else if (e.key === "Escape") {
            setPending(false);
            setText(canonical);
            setError(null);
          }
        }}
      />
      {error && <p id={errId} className="mt-0.5 max-w-[14rem] text-[11px] text-rose-700 dark:text-rose-300" role="alert">{error}</p>}
    </div>
  );
}
