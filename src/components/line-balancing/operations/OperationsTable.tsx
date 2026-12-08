import type { OBOperation } from "../../../types/pre-production/lineBalancing.types.ts";
import type { PrecedenceGraph } from "../../../utils/line-balancing/precedence.ts";
import { formatKpi } from "../../../utils/line-balancing/kpiFormat.ts";
import * as ui from "../../common/uiClasses.ts";

/** Read-only OB. Rows on a dependency cycle are highlighted. */
export default function OperationsTable({ ob, graph }: { ob: readonly OBOperation[]; graph: PrecedenceGraph }) {
  const ordered = [...ob].sort((a, b) => a.seq - b.seq);
  return (
    <div className={`${ui.tableWrap} max-h-[28rem]`}>
      <table className="w-full min-w-[600px] text-sm">
        <thead className="sticky top-0 bg-white dark:bg-[#1a2232]">
          <tr>
            {["Seq", "Operation", "Part", "M/C", "SMV", "TR", "Dep (typed)"].map((h) => (
              <th key={h} className={ui.th} scope="col">{h}</th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ordered.map((op) => {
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
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
