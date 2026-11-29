// Split Av (Phase 4d-4, D9, F7): the engine's splitMergedAvailableMinutes over
// 60 by Σ OB SMV of each member's assigned operations. Current and proposed
// values are shown first; nothing changes until Apply (one undo step).
import { useMemo } from "react";
import Drawer from "./Drawer.tsx";
import { useBoard } from "../board/BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { splitAvProposal } from "../../../utils/line-balancing/board/mergeActions.ts";
import { formatKpi, formatNumber } from "../../../utils/line-balancing/kpiFormat.ts";
import * as ui from "../../common/uiClasses.ts";

export default function SplitAvDrawer({ wsId }: { wsId: string }) {
  const ed = useLayoutEditor();
  const board = useBoard();
  // Recomputed from the current document, so a stale proposal can never be applied.
  const p = useMemo(() => splitAvProposal(ed.doc, ed.evaluation, wsId), [ed.doc, ed.evaluation, wsId]);
  return (
    <Drawer title="Split available minutes" subtitle="By each member's assigned SMV (OB), over the 60 minutes of one operator." onClose={board.closeDrawer}>
      {!p.ok ? <p className={ui.notice.error}>{p.error}</p> : (
        <>
          {p.value.equalSplit && <p className={ui.notice.info}>No member has assigned operations, so the engine splits equally.</p>}
          <table className="w-full text-sm">
            <thead><tr>{["WS", "Assigned SMV", "Av now", "Proposed Av"].map((h) => <th key={h} className={ui.th} scope="col">{h}</th>)}</tr></thead>
            <tbody>
              {p.value.members.map((m) => (
                <tr key={m.ws.id} className="border-t border-gray-100 dark:border-gray-800">
                  <th scope="row" className={`${ui.td} text-left`}>WS{m.ws.no}</th>
                  <td className={`${ui.td} font-mono`}>{formatNumber(m.assignedSmv, 3)}</td>
                  <td className={`${ui.td} font-mono`}>{formatKpi("minutes", m.current)}</td>
                  <td className={`${ui.td} font-mono ${m.current !== m.proposed ? "font-semibold" : ""}`}>{formatKpi("minutes", m.proposed)}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">Values are stored exactly (shown rounded). Total proposed: {formatKpi("minutes", p.value.proposedTotal)}.</p>
          {p.value.trial?.ok && (p.value.trial.newErrors.length + p.value.trial.resolvedErrors.length + p.value.trial.newWarnings.length + p.value.trial.resolvedWarnings.length > 0) && (
            <div className={ui.notice.info}>
              <ul className="list-disc pl-5 text-xs">
                {p.value.trial.resolvedWarnings.map((w, i) => <li key={`rw${i}`}>Resolves: {w.message}</li>)}
                {p.value.trial.resolvedErrors.map((w, i) => <li key={`re${i}`}>Resolves: {w.message}</li>)}
                {p.value.trial.newWarnings.map((w, i) => <li key={`nw${i}`}>New: {w.message}</li>)}
                {p.value.trial.newErrors.map((w, i) => <li key={`ne${i}`}>New error: {w.message}</li>)}
              </ul>
            </div>
          )}
          {ed.editable && (
            p.value.edit === null
              ? <p className="text-sm text-gray-600 dark:text-gray-300">The members already have these values. Nothing to apply.</p>
              : <button type="button" className={ui.buttonPrimary} onClick={() => { if (p.value.edit && board.perform(p.value.edit, `Split available minutes over WS${p.value.members.map((m) => m.ws.no).join(" + WS")}`)) board.closeDrawer(); }}>Apply split</button>
          )}
        </>
      )}
    </Drawer>
  );
}
