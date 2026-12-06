import { useMemo } from "react";
import { AlertTriangle, GripVertical } from "lucide-react";
import AssignListCell from "./AssignListCell.tsx";
import SmvCell from "./SmvCell.tsx";
import MoveToMenu from "./MoveToMenu.tsx";
import { useBoard } from "./BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { operationViews } from "../../../utils/line-balancing/board/boardSelectors.ts";
import { formatNumber } from "../../../utils/line-balancing/kpiFormat.ts";
import * as ui from "../../common/uiClasses.ts";

const STATUS = { over: "Over UCL", under: "Under LCL", within: "OK" } as const;

/** Operations with editable SMV and ASN / Sup WS lists, and the engine metrics. */
export default function OBTable() {
  const { doc, evaluation, editable } = useLayoutEditor();
  const board = useBoard();
  const rows = useMemo(() => operationViews(doc, evaluation), [doc, evaluation]);
  const targets = useMemo(() => [...doc.layout.workstations].sort((a, b) => a.no - b.no), [doc.layout.workstations]);

  return (
    <section className="rounded-lg bg-white shadow-sm dark:bg-[#1a2232]" aria-labelledby="ob-heading">
      <div className={ui.cardHeader}>
        <h2 id="ob-heading" className="text-sm font-semibold">Operations ({rows.length})</h2>
        <span className="text-xs text-gray-500 dark:text-gray-400">Edit an SMV and press Enter. Type WS numbers (e.g. 3, 4), drag a row onto a card, or use the row menu.</span>
      </div>
      <div className={`${ui.tableWrap} max-h-[32rem]`}>
        <table className="w-full min-w-[980px] text-sm">
          <thead className="sticky top-0 z-10 bg-white dark:bg-[#1a2232]">
            <tr>
              {editable && <th className={ui.th} scope="col"><span className="sr-only">Select</span></th>}
              {["Seq", "Operation", "M/C", "SMV", "TR", "ASN WS", "Sup WS", "Rate", "Workload", "Pred. workload", "R.MAN", "A.MAN", "Gap", "Status", ""].map((h, i) => (
                <th key={i} className={ui.th} scope="col">{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.map(({ op, metrics: m, assignedWsNos, supportWsNos, errors }) => {
              const unassigned = assignedWsNos.length === 0;
              return (
                <tr
                  key={op.seq}
                  id={`ob-row-${op.seq}`}
                  tabIndex={-1}
                  className={`border-t border-gray-100 align-top outline-none focus:bg-[#7367f0]/10 dark:border-gray-800 ${unassigned ? "bg-amber-50/60 dark:bg-amber-500/5" : ""}`}
                  draggable={editable}
                  onDragStart={(e) => {
                    if ((e.target as HTMLElement).tagName === "INPUT") return e.preventDefault();
                    e.dataTransfer.effectAllowed = "copyMove";
                    e.dataTransfer.setData("text/plain", `op ${op.seq}`);
                    board.startDrag({ kind: "op", seq: op.seq });
                  }}
                  onDragEnd={board.endDrag}
                >
                  {editable && (
                    <td className={ui.td}>
                      <input type="checkbox" className="h-3.5 w-3.5 accent-[#7367f0]" checked={board.selection.ops.includes(op.seq)} onChange={() => board.toggleOp(op.seq)} aria-label={`Select operation ${op.seq}`} />
                    </td>
                  )}
                  <td className={`${ui.td} font-mono`}>
                    {editable && <GripVertical size={12} className="mr-0.5 inline cursor-grab text-gray-400" aria-hidden />}
                    {op.seq}
                  </td>
                  <td className={ui.td}>
                    {op.operation}
                    {unassigned && <span className="ml-1 rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">unassigned</span>}
                    {m && !m.allocationValid && <span className="ml-1 rounded bg-rose-100 px-1 text-[10px] font-semibold text-rose-800 dark:bg-rose-500/15 dark:text-rose-300">invalid allocation</span>}
                    {errors.length > 0 && <span className="ml-1 text-rose-600" title={errors.map((w) => w.message).join(" ")}><AlertTriangle size={12} className="inline" aria-label={`${errors.length} engine errors`} /></span>}
                  </td>
                  <td className={`${ui.td} font-mono text-xs`}>{op.mcType}</td>
                  <td className={ui.td}><SmvCell seq={op.seq} smv={op.smv} /></td>
                  <td className={ui.td}>{op.isTrainingRequired ? "TR" : ""}</td>
                  <td className={ui.td}><AssignListCell seq={op.seq} role="assign" current={assignedWsNos} /></td>
                  <td className={ui.td}><AssignListCell seq={op.seq} role="support" current={supportWsNos} /></td>
                  <td className={`${ui.td} font-mono`}>{formatNumber(m?.rate, 1)}</td>
                  <td className={`${ui.td} font-mono`}>{formatNumber(m?.workload, 3)}</td>
                  <td className={`${ui.td} font-mono`}>{formatNumber(m?.predictedWorkload, 3)}</td>
                  <td className={`${ui.td} font-mono`}>{formatNumber(m?.rMan, 2)}</td>
                  <td className={`${ui.td} font-mono`}>{formatNumber(m?.aMan, 2)}</td>
                  <td className={`${ui.td} font-mono`}>{formatNumber(m?.manpowerGap, 2)}</td>
                  <td className={`${ui.td} text-xs`}>{m?.controlStatus ? STATUS[m.controlStatus] : "—"}</td>
                  <td className={ui.td}>
                    {editable && (
                      <MoveToMenu
                        label={`Assign or move operation ${op.seq}`}
                        items={[
                          ...targets.filter((t) => !assignedWsNos.includes(t.no)).map((t) => ({
                            key: `to-${t.id}`,
                            label: `${unassigned ? "Assign to" : "Move to"} WS${t.no}${t.mcType ? ` (${t.mcType})` : ""}`,
                            onSelect: () => board.dropFrom({ kind: "op", seq: op.seq }, t.id, false),
                          })),
                          ...(!unassigned ? targets.filter((t) => !assignedWsNos.includes(t.no)).map((t) => ({
                            key: `split-${t.id}`,
                            label: `Also on WS${t.no} (split)`,
                            onSelect: () => board.dropFrom({ kind: "op", seq: op.seq }, t.id, true),
                          })) : []),
                        ]}
                      />
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}
