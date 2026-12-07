// Saved layouts (Phase 4f): every stored version from the existing repository,
// with engine KPIs, search, status / style filters, sorting, paging and the
// version history of one layout. Filters live in the URL so the dashboard can
// link to them. Drafts open editable; approved versions open read-only.
import { useEffect, useRef, useState } from "react";
import { Link, useNavigate, useSearchParams } from "react-router-dom";
import { AlertTriangle, ArrowDown, ArrowUp, Eye, FilePlus2, FolderOpen, History, Lock, Pencil, RotateCcw, Search, SearchX, Trash2 } from "lucide-react";
import * as ui from "../../components/common/uiClasses.ts";
import PageHeader from "../../components/common/PageHeader.tsx";
import PageLoading from "../../components/common/PageLoading.tsx";
import EmptyState from "../../components/common/EmptyState.tsx";
import DeleteLayoutDialog, { type DeleteTarget } from "../../components/line-balancing/DeleteLayoutDialog.tsx";
import { useLayoutListing } from "../../hooks/useLayoutListing.ts";
import { layoutPath, ROUTES } from "../../utils/app/navigation.ts";
import { formatKpi } from "../../utils/line-balancing/kpiFormat.ts";
import { DEFAULT_FILTER, DEFAULT_SORT, filterFromParams, filterRows, filterToParams, pageOf, sortRows, styleOptions, type LayoutRow, type RowFilter, type Sort, type SortKey } from "../../utils/line-balancing/savedLayouts.ts";
import type { LayoutStatus, RepositoryError } from "../../types/pre-production/lineBalancingUi.types.ts";

const COLUMNS: { key: SortKey | null; label: string }[] = [
  { key: "name", label: "Layout" }, { key: "style", label: "Style" }, { key: "version", label: "Version" }, { key: "status", label: "Status" },
  { key: "plannedMP", label: "Planned MP" }, { key: "predictedOutput", label: "Predicted output" }, { key: "targetOutput", label: "Target" },
  { key: "updatedAt", label: "Updated" }, { key: null, label: "Approved by" }, { key: null, label: "Actions" },
];

function StatusBadge({ status, archived }: { status: LayoutStatus; archived: boolean }) {
  return (
    <span className="flex flex-wrap gap-1">
      <span className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold ${status === "approved" ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-sky-100 text-sky-800 dark:bg-sky-500/15 dark:text-sky-300"}`}>
        {status === "approved" ? <Lock size={10} aria-hidden /> : <Pencil size={10} aria-hidden />} {status === "approved" ? "Approved" : "Draft"}
      </span>
      {archived && <span className="rounded bg-gray-100 px-1.5 py-0.5 text-[11px] dark:bg-gray-800">Archived</span>}
    </span>
  );
}

const iconButton = `${ui.buttonSecondary} h-7 w-7 !p-0`;

export default function SavedLayouts() {
  const { state, reload, service } = useLayoutListing();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [sort, setSort] = useState<Sort>(DEFAULT_SORT);
  const [page, setPage] = useState(1);
  const [actionError, setActionError] = useState<RepositoryError | null>(null);
  const [deleting, setDeleting] = useState<DeleteTarget | null>(null);

  // The filter is component state (always current); the URL mirrors it. A URL
  // changed from outside (dashboard link, sidebar) replaces the filter.
  const search = params.toString();
  const [filter, setFilter] = useState<RowFilter>(() => filterFromParams(params));
  const filterRef = useRef(filter);
  useEffect(() => {
    if (filterToParams(filterRef.current).toString() === search) return;
    const f = filterFromParams(new URLSearchParams(search));
    filterRef.current = f;
    setFilter(f);
    setPage(1);
  }, [search]);
  const update = (patch: Partial<RowFilter>) => {
    const next = { ...filterRef.current, ...patch };
    filterRef.current = next;
    setFilter(next);
    setParams(filterToParams(next), { replace: true });
    setPage(1);
  };

  const rows = state.kind === "ready" ? state.listing.rows : [];
  const shown = sortRows(filterRows(rows, filter), sort);
  const paged = pageOf(shown, page);
  const styles = styleOptions(rows);
  const historyOf = filter.layoutId ? rows.find((r) => r.summary.layoutId === filter.layoutId) : null;

  const restore = async (r: LayoutRow) => {
    setActionError(null);
    const res = await service.createDraftFrom(r.summary.versionId, "restore");
    if (res.ok) navigate(layoutPath(res.value.versionId, "board"));
    else setActionError(res.error);
  };
  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === "asc" ? "desc" : "asc" } : { key, dir: key === "updatedAt" ? "desc" : "asc" }));

  const header = <PageHeader title={ROUTES.savedLayouts.title} description="Every layout version saved in this browser, with the engine's KPIs. Drafts open for editing; approved versions open read-only." actions={<Link to={ROUTES.newLayout.path} className={ui.buttonPrimary}><FilePlus2 size={14} aria-hidden /> New layout</Link>} />;
  if (state.kind === "loading") return <>{header}<PageLoading label="Loading saved layouts…" /></>;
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
  const { problems, failed, indexRepaired } = state.listing;

  return (
    <>
      {header}
      <div className="space-y-4">
        {(problems.length > 0 || failed.length > 0) && (
          <div className={ui.notice.warn} role="status">
            <p className="flex items-center gap-2 font-semibold"><AlertTriangle size={16} aria-hidden /> {problems.length + failed.length} stored record(s) could not be shown. They are kept unchanged.</p>
            <ul className="mt-1 list-disc pl-5 text-xs">
              {problems.slice(0, 5).map((p) => <li key={p.key}>{p.versionId}: {p.state === "unsupported" ? "created by a newer app version" : "unreadable"}{p.reason ? ` — ${p.reason}` : ""}</li>)}
              {failed.slice(0, 5).map((f) => <li key={f.versionId}>{f.versionId}: {f.message}</li>)}
            </ul>
            <p className="mt-1 text-xs">Back them up or inspect them in <Link className="underline" to={ROUTES.settings.path}>Rules &amp; settings → Data &amp; backup</Link>.</p>
          </div>
        )}
        {indexRepaired && <p className={`${ui.notice.info} text-xs`}>{indexRepaired}</p>}
        {actionError && (
          <p className={ui.notice.error} role="alert">
            {actionError.message}{" "}
            {actionError.draftVersionId && <Link className="underline" to={layoutPath(actionError.draftVersionId, "board")}>Open that draft</Link>}
          </p>
        )}

        {rows.length === 0 && problems.length === 0 ? (
          <EmptyState icon={FilePlus2} title="No saved layouts yet" message="Create a layout with the wizard; it is saved here as draft v1.">
            <Link to={ROUTES.newLayout.path} className={ui.buttonPrimary}>New layout</Link>
          </EmptyState>
        ) : (
          <>
            <section className={`${ui.card} grid gap-3 p-3 sm:grid-cols-2 lg:grid-cols-4`} aria-label="Search and filters">
              <div className="sm:col-span-2 lg:col-span-1">
                <label htmlFor="sl-q" className={ui.label}>Search</label>
                <div className="relative">
                  <Search size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-gray-400" aria-hidden />
                  <input id="sl-q" className={`${ui.input} pl-8`} value={filter.query} placeholder="Name, style, line or id" onChange={(e) => update({ query: e.target.value })} />
                </div>
              </div>
              <div>
                <label htmlFor="sl-status" className={ui.label}>Status</label>
                <select id="sl-status" className={ui.input} value={filter.status} onChange={(e) => update({ status: e.target.value as RowFilter["status"] })}>
                  <option value="all">All</option><option value="draft">Drafts</option><option value="approved">Approved</option>
                </select>
              </div>
              <div>
                <label htmlFor="sl-style" className={ui.label}>Style</label>
                <select id="sl-style" className={ui.input} value={filter.styleId} onChange={(e) => update({ styleId: e.target.value })}>
                  <option value="all">All styles</option>
                  {styles.map((s) => <option key={s.id} value={s.id}>{s.label}</option>)}
                </select>
              </div>
              <label className="flex items-center gap-2 self-end pb-2 text-sm">
                <input type="checkbox" checked={filter.showArchived} onChange={(e) => update({ showArchived: e.target.checked })} /> Show archived
              </label>
            </section>

            {filter.layoutId && (
              <p className={`${ui.notice.info} flex flex-wrap items-center justify-between gap-2`}>
                <span><History size={14} className="mr-1 inline" aria-hidden />Version history of <b>{historyOf?.summary.name ?? filter.layoutId}</b>. Approved versions never change; restoring creates a new draft.</span>
                <button type="button" className={ui.buttonSecondary} onClick={() => update({ layoutId: null })}>Show all layouts</button>
              </p>
            )}

            <p className="text-xs text-gray-500 dark:text-gray-400" role="status">{shown.length} of {rows.length} version(s)</p>

            {shown.length === 0 ? (
              <EmptyState icon={SearchX} title="No layouts match" message="Change the search text or filters.">
                <button type="button" className={ui.buttonSecondary} onClick={() => update(DEFAULT_FILTER)}>Clear filters</button>
              </EmptyState>
            ) : (
              <section className={ui.card} aria-label="Saved layouts">
                <div className={ui.tableWrap}>
                  <table className="w-full min-w-[60rem] text-sm">
                    <thead>
                      <tr className="border-b border-gray-200 dark:border-gray-700">
                        {COLUMNS.map((c) => (
                          <th key={c.label} scope="col" className={ui.th} aria-sort={c.key && sort.key === c.key ? (sort.dir === "asc" ? "ascending" : "descending") : undefined}>
                            {c.key ? (
                              <button type="button" className="inline-flex items-center gap-1 hover:underline" onClick={() => toggleSort(c.key as SortKey)}>
                                {c.label}{sort.key === c.key && (sort.dir === "asc" ? <ArrowUp size={12} aria-hidden /> : <ArrowDown size={12} aria-hidden />)}
                              </button>
                            ) : c.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {paged.items.map((r) => {
                        const s = r.summary;
                        return (
                          <tr key={s.versionId} className="border-t border-gray-100 dark:border-gray-800">
                            <th scope="row" className={`${ui.td} text-left font-medium`}>
                              <Link className="hover:underline" to={layoutPath(s.versionId, "board")}>{s.name}</Link>
                              <span className="block font-mono text-[10px] font-normal text-gray-500" title="Layout id">{s.layoutId}</span>
                            </th>
                            <td className={ui.td}>{s.styleLabel}<span className="block text-xs text-gray-500">{s.lineId}</span></td>
                            <td className={ui.td}>v{s.versionNo}{r.latest ? <span className="ml-1 text-[10px] text-gray-500">latest</span> : null}</td>
                            <td className={ui.td}><StatusBadge status={s.status} archived={s.archived} />{!r.feasible && <span className="mt-1 block text-[11px] text-rose-700 dark:text-rose-300">Not feasible</span>}</td>
                            <td className={`${ui.td} font-mono`}>{r.plannedMP}</td>
                            <td className={`${ui.td} font-mono`}>{formatKpi("predictedOutput", r.predictedOutput)}</td>
                            <td className={`${ui.td} font-mono`}>{r.targetOutput === null ? "—" : formatKpi("targetOutput", r.targetOutput)}</td>
                            <td className={`${ui.td} whitespace-nowrap text-xs`}>{new Date(s.updatedAt).toLocaleString()}</td>
                            <td className={`${ui.td} text-xs`}>{r.approvedBy ?? "—"}</td>
                            <td className={ui.td}>
                              <div className="flex gap-1">
                                <Link className={iconButton} to={layoutPath(s.versionId, "board")} title={s.status === "approved" ? "View" : "Edit"} aria-label={`${s.status === "approved" ? "View" : "Edit"} ${s.name} v${s.versionNo}`}>
                                  {s.status === "approved" ? <FolderOpen size={14} aria-hidden /> : <Pencil size={14} aria-hidden />}
                                </Link>
                                <Link className={iconButton} to={layoutPath(s.versionId, "review")} title="Review" aria-label={`Review ${s.name} v${s.versionNo}`}><Eye size={14} aria-hidden /></Link>
                                <button type="button" className={`${iconButton} text-rose-700 dark:text-rose-300`} onClick={() => setDeleting(s)} title="Delete" aria-label={`Delete ${s.name} v${s.versionNo}`}><Trash2 size={14} aria-hidden /></button>
                                {filter.layoutId && s.status === "approved" && (
                                  <button type="button" className={iconButton} onClick={() => void restore(r)} title="Restore as draft" aria-label={`Restore ${s.name} v${s.versionNo} as a new draft`}><RotateCcw size={14} aria-hidden /></button>
                                )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
                {paged.pages > 1 && (
                  <nav className="flex items-center justify-end gap-2 border-t border-gray-200 px-3 py-2 text-sm dark:border-gray-700" aria-label="Pages">
                    <button type="button" className={ui.buttonSecondary} disabled={paged.page <= 1} onClick={() => setPage(paged.page - 1)}>Previous</button>
                    <span>Page {paged.page} of {paged.pages}</span>
                    <button type="button" className={ui.buttonSecondary} disabled={paged.page >= paged.pages} onClick={() => setPage(paged.page + 1)}>Next</button>
                  </nav>
                )}
              </section>
            )}
          </>
        )}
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
