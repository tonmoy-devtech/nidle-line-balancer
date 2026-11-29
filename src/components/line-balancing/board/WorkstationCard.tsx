import { memo } from "react";
import { AlertTriangle, CheckCircle2, Info, Link2, UserX } from "lucide-react";
import OperationChip from "./OperationChip.tsx";
import MoveToMenu from "./MoveToMenu.tsx";
import { useRequestRemoval } from "./RemoveWorkstationDialog.tsx";
import { useBoard } from "./BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { formatKpi } from "../../../utils/line-balancing/kpiFormat.ts";
import { techDetailCount } from "../../../utils/line-balancing/techDetails.ts";
import type { WorkstationView } from "../../../utils/line-balancing/board/boardSelectors.ts";
import type { Workstation } from "../../../types/pre-production/lineBalancing.types.ts";

const REASON_TEXT: Record<string, string> = {
  NO_AVAILABLE_MINUTES: "no available minutes",
  INVALID_ASSIGNED_MINUTES: "assigned minutes invalid",
  ASSIGNED_EXCEEDS_AVAILABLE: "assigned > available",
  SUPPORT_EXCEEDS_AVAILABLE: "support > available",
  COMBINED_EXCEEDS_AVAILABLE: "assigned + support > available",
};

const CONTROL = { over: "Over UCL", under: "Under LCL", within: "Within limits" } as const;

/** One workstation: engine values only, rounded for display. A drop target for operations. */
function WorkstationCardImpl({ view, targets, operatorName }: { view: WorkstationView; targets: Workstation[]; operatorName: string | null }) {
  const { editable } = useLayoutEditor();
  const board = useBoard();
  const requestRemoval = useRequestRemoval();
  const { ws, metrics, errors, notices, assigned, support, reviews, empty } = view;
  const check = metrics?.minuteCheck;
  const hovered = board.hover?.wsId === ws.id && board.source !== null;
  const preview = board.preview?.wsId === ws.id ? board.preview : null;
  const order = targets.map((t) => t.id);

  const onTargetKey = (e: React.KeyboardEvent) => {
    if (!board.keyboardGrab) return;
    const i = order.indexOf(ws.id);
    if (["ArrowRight", "ArrowDown"].includes(e.key)) {
      e.preventDefault();
      board.setHover({ wsId: order[(i + 1) % order.length] as string, copy: false });
    } else if (["ArrowLeft", "ArrowUp"].includes(e.key)) {
      e.preventDefault();
      board.setHover({ wsId: order[(i - 1 + order.length) % order.length] as string, copy: false });
    } else if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      board.drop(ws.id, e.ctrlKey || e.metaKey);
    } else if (e.key === "Escape") {
      e.preventDefault();
      board.cancelGrab();
    }
  };

  return (
    <article
      id={`ws-card-${ws.id}`}
      tabIndex={-1}
      aria-label={`Workstation ${ws.no}`}
      className={`flex flex-col rounded-lg border bg-white text-sm shadow-sm outline-none transition-shadow dark:bg-[#1a2232] ${
        errors.length > 0 || (check && !check.valid) ? "border-rose-300 dark:border-rose-500/50" : "border-gray-200 dark:border-gray-700"
      } ${hovered ? "ring-2 ring-[#7367f0]" : ""} focus:ring-2 focus:ring-[#7367f0]`}
      onDragOver={(e) => {
        if (!editable || !board.source) return;
        e.preventDefault();
        const copy = e.ctrlKey || e.metaKey;
        e.dataTransfer.dropEffect = copy ? "copy" : "move";
        if (board.hover?.wsId !== ws.id || board.hover.copy !== copy) board.setHover({ wsId: ws.id, copy });
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node) && board.hover?.wsId === ws.id && !board.keyboardGrab) board.setHover(null);
      }}
      onDrop={(e) => {
        if (!editable) return;
        e.preventDefault();
        board.drop(ws.id, e.ctrlKey || e.metaKey);
      }}
    >
      <header className="flex items-start justify-between gap-2 border-b border-gray-100 px-3 py-2 dark:border-gray-800">
        <button
          type="button"
          data-drop-target={ws.id}
          tabIndex={board.keyboardGrab ? 0 : -1}
          onKeyDown={onTargetKey}
          aria-label={board.keyboardGrab ? `Drop on workstation ${ws.no}` : `Workstation ${ws.no}`}
          className="min-w-0 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7367f0]"
        >
          <span className="font-bold text-gray-900 dark:text-gray-100">WS{ws.no}</span>{" "}
          <span className="font-mono text-xs text-gray-600 dark:text-gray-300">{ws.mcType || "no M/C"}</span>
          {view.unit?.kind === "merged" && <Link2 size={12} className="ml-1 inline text-violet-500" aria-label="merged" />}
        </button>
        <div className="flex shrink-0 flex-wrap justify-end gap-1">
          {metrics?.controlStatus && metrics.controlStatus !== "within" && (
            <span className="rounded bg-amber-100 px-1.5 py-0.5 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">{CONTROL[metrics.controlStatus]}</span>
          )}
          {reviews.length > 0 && (
            <button type="button" onClick={() => board.openDrawer({ kind: "ws", wsId: ws.id, focus: reviews[0] })} className="rounded bg-violet-100 px-1.5 py-0.5 text-[10px] font-semibold text-violet-800 hover:underline dark:bg-violet-500/15 dark:text-violet-300">M-SMV to confirm</button>
          )}
          {techDetailCount(ws) > 0 && (
            <button type="button" onClick={() => board.openDrawer({ kind: "ws", wsId: ws.id })} aria-label={`WS${ws.no} technical details: ${techDetailCount(ws)} field(s) set. Open details`} title="Technical details set" className="rounded bg-sky-100 px-1.5 py-0.5 text-[10px] font-semibold text-sky-800 hover:underline dark:bg-sky-500/15 dark:text-sky-300">Tech {techDetailCount(ws)}</button>
          )}
          <MoveToMenu
            label={`WS${ws.no} actions`}
            items={[
              { key: "details", label: editable ? "Details & minutes…" : "Details…", onSelect: () => board.openDrawer({ kind: "ws", wsId: ws.id }) },
              { key: "support", label: "Support…", onSelect: () => board.openDrawer({ kind: "support", wsId: ws.id }) },
              ...(editable ? [{ key: "operator", label: "Operator…", onSelect: () => board.openDrawer({ kind: "operator", wsId: ws.id }) }] : []),
              { key: "groups", label: "Operation groups…", onSelect: () => board.openDrawer({ kind: "group", wsId: ws.id }) },
              ...(editable && view.unit?.kind !== "merged" ? [{ key: "merge", label: `Merge WS${ws.no} with…`, onSelect: () => board.openDrawer({ kind: "merge", preselect: [ws.id] }) }] : []),
              ...(editable ? [{ key: "remove", label: `Remove WS${ws.no}…`, danger: true, onSelect: () => requestRemoval(ws.id) }] : []),
            ]}
          />
        </div>
      </header>

      <div className="space-y-2 px-3 py-2">
        <p className="flex items-center gap-1 text-xs">
          {editable ? (
            <button type="button" onClick={() => board.openDrawer({ kind: "operator", wsId: ws.id })} className="flex items-center gap-1 rounded text-left hover:underline focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7367f0]" aria-label={`Operator of WS${ws.no}: ${operatorName ?? "unstaffed"}. Change operator`}>
              {operatorName ? <span className="font-medium">{operatorName}</span> : <span className="flex items-center gap-1 text-gray-500"><UserX size={12} aria-hidden /> unstaffed — assign</span>}
            </button>
          ) : operatorName ? <span className="font-medium">{operatorName}</span> : <span className="flex items-center gap-1 text-gray-500"><UserX size={12} aria-hidden /> unstaffed</span>}
          {ws.deviceId && <span className="text-gray-500 dark:text-gray-400">· device {ws.deviceId}</span>}
        </p>

        {metrics && (
          <dl className="grid grid-cols-4 gap-1 text-[11px]">
            {[
              ["Av", metrics.avMin],
              [metrics.assignedMinutesSource === "explicit" ? "Asgn (set)" : "Asgn", metrics.assignedMinutes],
              ["Sup", metrics.supportBudget],
              ["Total", check?.totalMinutes ?? null],
            ].map(([k, v]) => (
              <div key={k as string}>
                <dt className="text-gray-500 dark:text-gray-400">{k}</dt>
                <dd className="font-mono">{formatKpi("minutes", v as number | null).replace(" min/hr", "")}</dd>
              </div>
            ))}
          </dl>
        )}
        {check && (check.valid ? (
          <p className="flex items-center gap-1 text-[11px] text-emerald-700 dark:text-emerald-300"><CheckCircle2 size={12} aria-hidden /> Minute rule OK</p>
        ) : (
          <p className="flex items-start gap-1 text-[11px] font-medium text-rose-700 dark:text-rose-300" role="note">
            <AlertTriangle size={12} className="mt-0.5 shrink-0" aria-hidden />
            Minute rule broken: {check.reasons.map((r) => REASON_TEXT[r] ?? r).join("; ")}. Excess {formatKpi("minutes", check.excessMinutes)}.
          </p>
        ))}
        {metrics && (
          <p className="text-[11px] text-gray-600 dark:text-gray-300">
            Load {formatKpi("load", metrics.load)} · predicted {formatKpi("load", metrics.predictedLoad)}
          </p>
        )}

        {empty ? (
          <p className="rounded border border-dashed border-gray-300 px-2 py-3 text-center text-xs text-gray-500 dark:border-gray-600">Empty: not counted in layout MP{editable ? ". Drop operations here." : "."}</p>
        ) : (
          <>
            {assigned.length > 0 && <ul className="space-y-1" aria-label={`Assigned operations on WS${ws.no}`}>{assigned.map((c) => <OperationChip key={`a-${c.seq}`} chip={c} ws={ws} targets={targets} />)}</ul>}
            {support.length > 0 && (
              <div>
                <p className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-sky-700 dark:text-sky-300">Support</p>
                <ul className="space-y-1" aria-label={`Support operations on WS${ws.no}`}>{support.map((c) => <OperationChip key={`s-${c.seq}`} chip={c} ws={ws} targets={targets} />)}</ul>
              </div>
            )}
          </>
        )}

        {preview && (
          <div className={`rounded p-2 text-[11px] ${preview.result?.ok && preview.result.newErrors.length === 0 ? "bg-emerald-50 text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200" : "bg-amber-50 text-amber-900 dark:bg-amber-500/10 dark:text-amber-200"}`} role="status">
            {preview.plan.kind === "none" && <>Cannot drop: {preview.plan.reason}</>}
            {preview.plan.kind === "chooseSource" && <>Drop to choose which WS to move operation {preview.plan.seq} from.</>}
            {preview.plan.kind === "edit" && preview.result?.ok && (
              preview.result.newErrors.length === 0
                ? <>{preview.plan.description}: no new engine errors.</>
                : <>{preview.plan.description}: {preview.result.newErrors.length} new engine error{preview.result.newErrors.length === 1 ? "" : "s"} — {preview.result.newErrors.map((w) => w.message).join(" ")} (allowed; shown as errors)</>
            )}
            {preview.plan.kind === "edit" && preview.result && !preview.result.ok && <>Cannot drop: {preview.result.reason}</>}
          </div>
        )}

        {errors.length > 0 && (
          <ul className="space-y-0.5 text-[11px] text-rose-700 dark:text-rose-300" aria-label={`Engine errors on WS${ws.no}`}>
            {errors.map((w, i) => <li key={i} className="flex gap-1"><AlertTriangle size={11} className="mt-0.5 shrink-0" aria-hidden />{w.message}</li>)}
          </ul>
        )}
        {notices.length > 0 && (
          <details className="text-[11px] text-gray-600 dark:text-gray-300">
            <summary className="cursor-pointer"><Info size={11} className="mr-1 inline" aria-hidden />{notices.length} note{notices.length === 1 ? "" : "s"}</summary>
            <ul className="mt-1 list-disc pl-4">{notices.map((w, i) => <li key={i}>{w.message}</li>)}</ul>
          </details>
        )}
      </div>
    </article>
  );
}

export default memo(WorkstationCardImpl);
