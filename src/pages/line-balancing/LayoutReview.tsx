// Review & approve (Phase 4f). Shows the open version as the engine evaluates
// it (shared editor state), the approval checklist from the same blockers the
// service enforces, and the approval form. Approval goes through
// service.approve, which re-checks everything and writes atomically; the
// approved version then reloads read-only. Nothing is recalculated here.
import { useEffect, useMemo, useState } from "react";
import { useNavigate } from "react-router-dom";
import { AlertTriangle, CheckCircle2, Lock, ShieldCheck, XCircle } from "lucide-react";
import * as ui from "../../components/common/uiClasses.ts";
import Spinner from "../../components/common/Spinner.tsx";
import BoardHeader from "../../components/line-balancing/board/BoardHeader.tsx";
import KpiStrip from "../../components/line-balancing/board/KpiStrip.tsx";
import ConstraintPanel from "../../components/line-balancing/board/ConstraintPanel.tsx";
import Dialog from "../../components/line-balancing/board/Dialog.tsx";
import { useLayoutEditor } from "../../contexts/LayoutEditorContext.tsx";
import { layoutPath } from "../../utils/app/navigation.ts";
import { reviewChecklist } from "../../utils/line-balancing/savedLayouts.ts";
import { formatKpi } from "../../utils/line-balancing/kpiFormat.ts";
import { compareObWithMaster } from "../../utils/line-balancing/masterSmvComparison.ts";
import { loadMasterData } from "../../services/line-balancing/masterData.service.ts";
import type { OBOperation } from "../../types/pre-production/lineBalancing.types.ts";
import type { RepositoryError } from "../../types/pre-production/lineBalancingUi.types.ts";

function Check({ ok, children }: { ok: boolean; children: React.ReactNode }) {
  return (
    <li className="flex gap-2">
      {ok ? <CheckCircle2 size={16} className="mt-0.5 shrink-0 text-emerald-600" aria-hidden /> : <XCircle size={16} className="mt-0.5 shrink-0 text-rose-600" aria-hidden />}
      <span><span className="sr-only">{ok ? "Passed: " : "Blocking: "}</span>{children}</span>
    </li>
  );
}

function WorkstationTable() {
  const { doc, evaluation } = useLayoutEditor();
  const names = useMemo(() => new Map(doc.context.operators.map((o) => [o.id, o.name])), [doc.context.operators]);
  const metrics = useMemo(() => new Map(evaluation.metrics.workstations.map((m) => [m.id, m])), [evaluation]);
  const ws = [...doc.layout.workstations].sort((a, b) => a.no - b.no);
  return (
    <section className={ui.card} aria-labelledby="review-ws-heading">
      <h2 id="review-ws-heading" className="border-b border-gray-200 px-4 py-3 text-sm font-semibold dark:border-gray-700">Workstations ({ws.length})</h2>
      <div className={ui.tableWrap}>
        <table className="w-full text-sm">
          <thead>
            <tr>
              {["WS", "Machine", "Operator", "Operations (support)", "Av", "Minute rule", "Load", "Status"].map((h) => <th key={h} scope="col" className={ui.th}>{h}</th>)}
            </tr>
          </thead>
          <tbody>
            {ws.map((w) => {
              const m = metrics.get(w.id);
              const op = w.operator.trim();
              return (
                <tr key={w.id} id={`ws-card-${w.id}`} tabIndex={-1} className="border-t border-gray-100 focus:outline-2 focus:outline-[#7367f0] dark:border-gray-800">
                  <th scope="row" className={`${ui.td} text-left font-semibold`}>WS{w.no}</th>
                  <td className={`${ui.td} font-mono text-xs`}>{w.mcType || "—"}</td>
                  <td className={ui.td}>{op ? `${names.get(op) ?? op} (${op})` : <span className="text-gray-500">unstaffed</span>}</td>
                  <td className={`${ui.td} text-xs`}>{w.assignOps.map((r) => r.seq).join(", ") || "—"}{w.supportOps.length > 0 ? ` (${w.supportOps.map((r) => r.seq).join(", ")})` : ""}</td>
                  <td className={`${ui.td} font-mono text-xs`}>{formatKpi("minutes", w.avMin)}</td>
                  <td className={`${ui.td} text-xs`}>{m?.minuteCheck.valid ? "OK" : <span className="text-rose-700 dark:text-rose-300">Broken</span>}</td>
                  <td className={`${ui.td} font-mono text-xs`}>{formatKpi("load", m?.load ?? null)}</td>
                  <td className={`${ui.td} text-xs`}>{m?.controlStatus === "over" ? "Over UCL" : m?.controlStatus === "under" ? "Under LCL" : m?.controlStatus === "within" ? "Within" : "—"}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/** The master OB of this layout's style: undefined while loading, null when not in master data. */
function useMasterOb(styleId: string): OBOperation[] | null | undefined {
  const [ob, setOb] = useState<OBOperation[] | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    loadMasterData()
      .then((m) => alive && setOb(m.dataset.styles.find((s) => s.id === styleId)?.ob ?? null))
      .catch(() => alive && setOb(null));
    return () => {
      alive = false;
    };
  }, [styleId]);
  return ob;
}

/** OB SMVs that differ from the style's master OB, shown before (and after) approval. */
function MasterSmvCheck() {
  const { doc } = useLayoutEditor();
  const masterOb = useMasterOb(doc.styleId);
  const cmp = useMemo(() => (masterOb === undefined ? null : compareObWithMaster(doc.layout.ob, masterOb, doc.changeLog)), [doc.layout.ob, doc.changeLog, masterOb]);
  if (!cmp) return null;
  if (!cmp.styleFound) {
    return <p className={ui.notice.info}>Style &quot;{doc.styleLabel}&quot; is not in master data, so OB SMVs cannot be compared with master.</p>;
  }
  const extra = cmp.notInMaster.length + cmp.missingFromLayout.length;
  if (cmp.differences.length === 0 && extra === 0) {
    return <p className={ui.notice.ok}>Every OB SMV matches master data.</p>;
  }
  return (
    <section className={`${ui.card} p-4`} aria-labelledby="smv-master-heading">
      <h2 id="smv-master-heading" className="flex items-center gap-2 text-sm font-semibold text-amber-800 dark:text-amber-300">
        <AlertTriangle size={16} aria-hidden /> SMV differs from master ({cmp.differences.length})
      </h2>
      <p className="mt-1 text-xs text-gray-600 dark:text-gray-300">This layout uses OB SMVs that are not the style&apos;s master values. Check them before approving: every output and efficiency depends on them.</p>
      {cmp.differences.length > 0 && (
        <div className={`mt-2 ${ui.tableWrap}`}>
          <table className="w-full text-sm">
            <thead><tr>{["Seq", "Operation", "Master SMV", "Layout SMV", "Logged change"].map((h) => <th key={h} scope="col" className={ui.th}>{h}</th>)}</tr></thead>
            <tbody>
              {cmp.differences.map((d) => (
                <tr key={d.seq} className="border-t border-gray-100 dark:border-gray-800">
                  <th scope="row" className={`${ui.td} text-left font-semibold`}>{d.seq}</th>
                  <td className={ui.td}>{d.operation}</td>
                  <td className={`${ui.td} font-mono text-xs`}>{d.masterSmv}</td>
                  <td className={`${ui.td} font-mono text-xs font-semibold text-amber-700 dark:text-amber-300`}>{d.layoutSmv}</td>
                  <td className={`${ui.td} text-xs`}>{d.lastLoggedEdit ? `${new Date(d.lastLoggedEdit.at).toLocaleString()}: ${d.lastLoggedEdit.value} → ${d.lastLoggedEdit.newValue}` : <span className="text-gray-500">Not in this layout&apos;s change log</span>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      {cmp.notInMaster.length > 0 && <p className="mt-2 text-xs">Operations not in master: {cmp.notInMaster.join(", ")}.</p>}
      {cmp.missingFromLayout.length > 0 && <p className="mt-1 text-xs">Master operations missing from this layout: {cmp.missingFromLayout.join(", ")}.</p>}
    </section>
  );
}

function ApprovalForm() {
  const ed = useLayoutEditor();
  const { doc, evaluation, dirty } = ed;
  const list = reviewChecklist(doc, evaluation, dirty);
  const [by, setBy] = useState("");
  const [note, setNote] = useState("");
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<RepositoryError | null>(null);
  const nameMissing = by.trim() === "";

  const approve = async () => {
    if (busy) return;
    setBusy(true);
    setError(null);
    const r = await ed.service.approve(doc.versionId, doc.revision, { by, note });
    setBusy(false);
    setConfirming(false);
    if (!r.ok) return setError(r.error);
    ed.load(r.value);
  };

  return (
    <section className={`${ui.card} p-4`} aria-labelledby="approve-heading">
      <h2 id="approve-heading" className="flex items-center gap-2 text-sm font-semibold"><ShieldCheck size={16} className="text-[#7367f0]" aria-hidden /> Approval</h2>
      <ul className="my-3 space-y-1 text-sm">
        <Check ok={!list.unsaved}>{list.unsaved ? "Unsaved changes: save the draft on the board first (the stored version is what gets approved)." : "Saved: the stored version is the one shown."}</Check>
        <Check ok={!list.blocking.some((b) => b.code === "MANUAL_SMV_UNCONFIRMED")}>{list.blocking.some((b) => b.code === "MANUAL_SMV_UNCONFIRMED") ? "A Manual SMV is waiting for confirmation (D9): confirm or replace it on the board." : "Every Manual SMV is confirmed (D9)."}</Check>
        <Check ok={evaluation.feasible}>{evaluation.feasible ? "The engine judges the layout feasible (no errors, no minute violations)." : "The engine judges the layout not feasible: fix the errors listed below on the board."}</Check>
      </ul>
      {list.blocking.length > 0 && (
        <ul className="mb-3 list-disc space-y-1 pl-5 text-xs text-rose-800 dark:text-rose-200">{list.blocking.map((b, i) => <li key={i}>{b.message}</li>)}</ul>
      )}
      {list.settingsNotes.length > 0 && (
        <div className={`mb-3 ${ui.notice.warn}`}><p className="font-semibold">Warnings (not blocking):</p><ul className="list-disc pl-5 text-xs">{list.settingsNotes.map((m) => <li key={m}>{m}</li>)}</ul></div>
      )}

      {ed.phone ? (
        <p className={ui.notice.info}>Approval needs a tablet or desktop.</p>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <label htmlFor="approver" className={ui.label}>Approver name</label>
            <input id="approver" className={`${ui.input} ${error && nameMissing ? ui.inputError : ""}`} value={by} onChange={(e) => setBy(e.target.value)} aria-describedby="approver-help" />
            <p id="approver-help" className="mt-1 text-[11px] text-gray-500">A typed name recorded with the approval (not a sign-in).</p>
          </div>
          <div>
            <label htmlFor="approval-note" className={ui.label}>Note (optional)</label>
            <input id="approval-note" className={ui.input} value={note} onChange={(e) => setNote(e.target.value)} />
          </div>
          <div className="sm:col-span-2">
            <button type="button" className={ui.buttonPrimary} disabled={!list.canApprove || nameMissing || busy} onClick={() => setConfirming(true)}>
              <ShieldCheck size={14} aria-hidden /> Approve version {doc.versionNo}…
            </button>
            {!list.canApprove && <p className="mt-1 text-xs text-gray-500">Resolve the blocking items above first.</p>}
            {list.canApprove && nameMissing && <p className="mt-1 text-xs text-gray-500">Enter the approver&apos;s name.</p>}
          </div>
        </div>
      )}
      {error && (
        <div className={`mt-3 ${ui.notice.error}`} role="alert">
          <p>Not approved: {error.message} Nothing was changed.</p>
          {error.details.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs">{error.details.slice(0, 5).map((d) => <li key={d}>{d}</li>)}</ul>}
        </div>
      )}

      {confirming && (
        <Dialog title={`Approve version ${doc.versionNo}?`} onClose={() => !busy && setConfirming(false)}>
          <p className="text-sm">&quot;{doc.name}&quot; v{doc.versionNo} will be approved by <b>{by}</b>{note ? <> with the note &quot;{note}&quot;</> : null}. The approved version becomes read-only and can never be changed; later changes need a new draft.</p>
          <div className="mt-4 flex justify-end gap-2">
            <button type="button" className={ui.buttonSecondary} onClick={() => setConfirming(false)} disabled={busy}>Cancel</button>
            <button type="button" className={ui.buttonPrimary} onClick={() => void approve()} disabled={busy}>{busy ? <><Spinner size="xs" /> Approving…</> : "Approve"}</button>
          </div>
        </Dialog>
      )}
    </section>
  );
}

function ApprovedRecord() {
  const ed = useLayoutEditor();
  const navigate = useNavigate();
  const a = ed.doc.approval;
  const [err, setErr] = useState<RepositoryError | null>(null);
  if (!a) return null;
  const createDraft = async () => {
    const r = await ed.service.createDraftFrom(ed.doc.versionId, "edit");
    if (r.ok) navigate(layoutPath(r.value.versionId, "board"));
    else setErr(r.error);
  };
  const cmp = ed.approvalComparison;
  return (
    <section className={`${ui.card} p-4`} aria-labelledby="approved-heading">
      <h2 id="approved-heading" className="flex items-center gap-2 text-sm font-semibold"><Lock size={16} className="text-emerald-600" aria-hidden /> Approved: read-only</h2>
      <dl className="mt-2 grid gap-2 text-sm sm:grid-cols-4">
        <div><dt className="text-xs text-gray-500">Approved by</dt><dd className="font-medium">{a.by}</dd></div>
        <div><dt className="text-xs text-gray-500">At</dt><dd>{new Date(a.at).toLocaleString()}</dd></div>
        <div><dt className="text-xs text-gray-500">Engine</dt><dd className="font-mono text-xs">{a.engineVersion}</dd></div>
        <div><dt className="text-xs text-gray-500">Note</dt><dd>{a.note || "—"}</dd></div>
      </dl>
      {cmp && (cmp.matches
        ? <p className={`mt-3 ${ui.notice.ok}`}>Re-evaluation matches the approved result exactly.</p>
        : <p className={`mt-3 ${ui.notice.warn}`} role="alert"><AlertTriangle size={14} className="mr-1 inline" aria-hidden />Re-evaluation differs from the approved result in {cmp.differences.map((d) => d.field).join(", ")}.</p>)}
      <button type="button" className={`mt-3 ${ui.buttonSecondary}`} onClick={() => void createDraft()}>Create a draft to edit</button>
      {err && <p className={`mt-2 ${ui.notice.error}`} role="alert">{err.message}{err.draftVersionId && <> <button type="button" className="underline" onClick={() => navigate(layoutPath(err.draftVersionId as string, "board"))}>Open that draft</button></>}</p>}
    </section>
  );
}

function Metadata() {
  const { doc, loaded } = useLayoutEditor();
  const items: [string, string][] = [
    ["Layout id", doc.layoutId], ["Version id", doc.versionId], ["Version", `v${doc.versionNo} · rev ${doc.revision}`], ["Status", doc.status],
    ["Style", doc.styleLabel], ["Line", doc.lineId], ["Origin", doc.origin.kind], ["Data", doc.dataSource],
    ["Created", new Date(doc.createdAt).toLocaleString()], ["Updated", new Date(doc.updatedAt).toLocaleString()],
    ["Schema", loaded.migratedFrom !== null ? `v${doc.schemaVersion} (read from v${loaded.migratedFrom})` : `v${doc.schemaVersion}`],
    ["Target output", formatKpi("targetOutput", doc.layout.settings.targetOutputPerHour)],
  ];
  return (
    <section className={`${ui.card} p-4`} aria-labelledby="meta-heading">
      <h2 id="meta-heading" className="mb-2 text-sm font-semibold">Layout details</h2>
      <dl className="grid grid-cols-2 gap-2 text-sm sm:grid-cols-4">
        {items.map(([k, v]) => <div key={k} className="min-w-0"><dt className="text-xs text-gray-500 dark:text-gray-400">{k}</dt><dd className="truncate font-medium" title={v}>{v}</dd></div>)}
      </dl>
      <details className="mt-3 text-xs">
        <summary className="cursor-pointer">Change history ({doc.changeLog.length})</summary>
        <ol className="mt-1 space-y-1">{[...doc.changeLog].reverse().map((e, i) => <li key={i}><span className="text-gray-500">{new Date(e.at).toLocaleString()} · {e.kind}</span> — {e.message}</li>)}</ol>
      </details>
    </section>
  );
}

export default function LayoutReview() {
  const { approved } = useLayoutEditor();
  return (
    <div className="space-y-4">
      <BoardHeader view="review" />
      <MasterSmvCheck />
      {approved ? <ApprovedRecord /> : <ApprovalForm />}
      <KpiStrip />
      <Metadata />
      <WorkstationTable />
      <ConstraintPanel />
    </div>
  );
}
