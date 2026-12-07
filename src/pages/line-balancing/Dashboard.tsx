// Dashboard (Phase 4f): counts and recent layouts from the saved-layouts
// listing (repository + engine), reloaded on every visit. No demo numbers.
import { useState } from "react";
import { Link } from "react-router-dom";
import { AlertTriangle, FilePlus2, FolderOpen, Lock, Pencil, Trash2 } from "lucide-react";
import * as ui from "../../components/common/uiClasses.ts";
import PageHeader from "../../components/common/PageHeader.tsx";
import PageLoading from "../../components/common/PageLoading.tsx";
import EmptyState from "../../components/common/EmptyState.tsx";
import DeleteLayoutDialog, { type DeleteTarget } from "../../components/line-balancing/DeleteLayoutDialog.tsx";
import { useLayoutListing } from "../../hooks/useLayoutListing.ts";
import { layoutPath, ROUTES } from "../../utils/app/navigation.ts";
import { formatKpi } from "../../utils/line-balancing/kpiFormat.ts";
import { dashboardStats } from "../../utils/line-balancing/savedLayouts.ts";

function Tile({ label, value, to, hint }: { label: string; value: number | string; to?: string; hint?: string }) {
  const body = (
    <>
      <span className="text-xs text-gray-500 dark:text-gray-400">{label}</span>
      <span className="mt-1 block text-2xl font-bold text-gray-900 dark:text-gray-100">{value}</span>
      {hint && <span className="mt-1 block text-[11px] text-gray-500 dark:text-gray-400">{hint}</span>}
    </>
  );
  return to
    ? <Link to={to} className={`${ui.card} block p-4 hover:ring-2 hover:ring-[#7367f0]/40 focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7367f0]`}>{body}</Link>
    : <div className={`${ui.card} p-4`}>{body}</div>;
}

export default function Dashboard() {
  const { state, reload, service } = useLayoutListing();
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);
  const header = <PageHeader title={ROUTES.dashboard.title} description="Layouts saved in this browser (simulated data)." actions={<Link to={ROUTES.newLayout.path} className={ui.buttonPrimary}><FilePlus2 size={14} aria-hidden /> New layout</Link>} />;
  if (state.kind === "loading") return <>{header}<PageLoading label="Loading dashboard…" /></>;
  if (state.kind === "error") {
    return (
      <>
        {header}
        <div className={ui.notice.error} role="alert">
          <p>Saved layouts could not be read: {state.error.message}</p>
          <button type="button" className={`mt-2 ${ui.buttonSecondary}`} onClick={() => void reload()}>Try again</button>
        </div>
      </>
    );
  }
  const s = dashboardStats(state.listing);
  if (s.versions === 0 && s.unreadable === 0) {
    return (
      <>
        {header}
        <EmptyState icon={FilePlus2} title="No layouts yet" message="Start with the new-layout wizard: choose a style and line, then run AI Suggest or start manually.">
          <Link to={ROUTES.newLayout.path} className={ui.buttonPrimary}>New layout</Link>
        </EmptyState>
      </>
    );
  }
  const saved = ROUTES.savedLayouts.path;
  return (
    <>
      {header}
      <div className="space-y-4">
        <section className="grid grid-cols-2 gap-3 lg:grid-cols-5" aria-label="Layout counts">
          <Tile label="Layouts" value={s.layouts} to={saved} hint={`${s.versions} version(s) in total`} />
          <Tile label="Drafts" value={s.drafts} to={`${saved}?status=draft`} hint="Editable" />
          <Tile label="Approved" value={s.approved} to={`${saved}?status=approved`} hint="Read-only" />
          <Tile label="Archived" value={s.archived} to={`${saved}?archived=1`} />
          <Tile label="Last updated" value={s.lastUpdated ? new Date(s.lastUpdated).toLocaleDateString() : "—"} hint={s.lastUpdated ? new Date(s.lastUpdated).toLocaleTimeString() : undefined} />
        </section>

        {s.unreadable > 0 && (
          <p className={`${ui.notice.warn} flex items-center gap-2`} role="status">
            <AlertTriangle size={16} aria-hidden /> {s.unreadable} stored record(s) cannot be read and are kept unchanged. See <Link className="underline" to={saved}>Saved layouts</Link>.
          </p>
        )}

        <section className={ui.card} aria-labelledby="recent-heading">
          <div className={ui.cardHeader}>
            <h2 id="recent-heading" className="text-sm font-semibold">Recent layouts</h2>
            <Link to={saved} className="inline-flex items-center gap-1 text-sm text-[#7367f0] hover:underline"><FolderOpen size={14} aria-hidden /> All saved layouts</Link>
          </div>
          <ul className="divide-y divide-gray-100 dark:divide-gray-800">
            {s.recent.map((r) => (
              <li key={r.summary.versionId} className="flex flex-wrap items-center justify-between gap-2 px-4 py-3 text-sm">
                <div className="min-w-0">
                  <Link to={layoutPath(r.summary.versionId, "board")} className="font-medium hover:underline">{r.summary.name}</Link>
                  <span className="block text-xs text-gray-500 dark:text-gray-400">{r.summary.styleLabel} · v{r.summary.versionNo} · {new Date(r.summary.updatedAt).toLocaleString()}</span>
                </div>
                <div className="flex flex-wrap items-center gap-3 text-xs">
                  <span className="inline-flex items-center gap-1">{r.summary.status === "approved" ? <Lock size={12} aria-hidden /> : <Pencil size={12} aria-hidden />} {r.summary.status === "approved" ? `Approved${r.approvedBy ? ` by ${r.approvedBy}` : ""}` : "Draft"}</span>
                  <span>Predicted {formatKpi("predictedOutput", r.predictedOutput)}</span>
                  <span className={r.feasible ? "text-emerald-700 dark:text-emerald-300" : "text-rose-700 dark:text-rose-300"}>{r.feasible ? "Feasible" : "Not feasible"}</span>
                  <Link to={layoutPath(r.summary.versionId, "review")} className="text-[#7367f0] hover:underline" aria-label={`Review ${r.summary.name} v${r.summary.versionNo}`}>Review</Link>
                  <button type="button" className="inline-flex items-center cursor-pointer gap-1 text-rose-700 hover:underline dark:text-rose-300" aria-label={`Delete ${r.summary.name} v${r.summary.versionNo}`} onClick={() => setDeleting(r.summary)}>
                    <Trash2 size={12} aria-hidden /> Delete
                  </button>
                </div>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {deleting && (
        <DeleteLayoutDialog
          key={deleting.versionId}
          target={deleting}
          onCancel={() => setDeleting(null)}
          onDelete={async () => {
            const r = await service.deleteDraft(deleting.versionId);
            if (!r.ok) return r.error.message;
            setDeleting(null);
            await reload();
            return null;
          }}
        />
      )}
    </>
  );
}
