import type { OBOperation } from "../../../types/pre-production/lineBalancing.types.ts";
import type { PrecedenceGraph } from "../../../utils/line-balancing/precedence.ts";
import { formatKpi } from "../../../utils/line-balancing/kpiFormat.ts";
import * as ui from "../../common/uiClasses.ts";

/** Read-only OB with each operation's predecessors and where they come from (Dep or inferred). */
export default function OperationsTable({ ob, graph }: { ob: readonly OBOperation[]; graph: PrecedenceGraph }) {
  const ordered = [...ob].sort((a, b) => a.seq - b.seq);
  return (
    <div className={`${ui.tableWrap} max-h-[28rem]`}>
      <table className="w-full min-w-[760px] text-sm">
        <thead className="sticky top-0 bg-white dark:bg-[#1a2232]">
          <tr>
            {["Seq", "Operation", "Part", "M/C", "SMV", "TR", "Dep (typed)", "Predecessors", "Source"].map((h) => (
              <th key={h} className={ui.th} scope="col">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ordered.map((op) => {
            const preds = graph.predecessors.get(op.seq) ?? [];
            const source = graph.source.get(op.seq);
            const onCycle = graph.cycleSeqs.includes(op.seq);
            return (
              <tr key={op.seq} className={`border-t border-gray-100 dark:border-gray-800 ${onCycle ? "bg-rose-50 dark:bg-rose-500/10" : ""}`}>
                <td className={`${ui.td} font-mono`}>{op.seq}</td>
                <td className={ui.td}>{op.operation}</td>
                <td className={`${ui.td} text-gray-600 dark:text-gray-300`}>{op.part?.partName ?? "—"}</td>
                <td className={`${ui.td} font-mono text-xs`}>{op.mcType}</td>
                <td className={`${ui.td} font-mono`}>{formatKpi("styleSmv", op.smv).replace(" min/pc", "")}</td>
                <td className={ui.td}>{op.isTrainingRequired ? <span className="rounded bg-amber-100 px-1.5 py-0.5 text-xs font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">TR</span> : ""}</td>
                <td className={`${ui.td} font-mono text-xs`}>{op.dep ?? "—"}</td>
                <td className={`${ui.td} font-mono text-xs`}>{preds.length > 0 ? preds.join(", ") : "start"}</td>
                <td className={ui.td}>
                  {preds.length === 0 ? "" : source === "explicit"
                    ? <span className="rounded bg-sky-100 px-1.5 py-0.5 text-xs font-semibold text-sky-800 dark:bg-sky-500/15 dark:text-sky-300">Dep</span>
                    : <span className="rounded bg-gray-100 px-1.5 py-0.5 text-xs font-semibold text-gray-700 dark:bg-gray-700 dark:text-gray-200" title="Inferred from parts and sequence (provisional assumption)">Inferred</span>}
                  {onCycle && <span className="ml-1 rounded bg-rose-100 px-1.5 py-0.5 text-xs font-semibold text-rose-800 dark:bg-rose-500/15 dark:text-rose-300">Cycle</span>}
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
