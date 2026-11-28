// Board route. The workstation board itself is Phase 4d. Until then this page
// confirms that a layout version was saved (Phase 4c handoff, decision D15):
// read-only facts loaded through the Phase 4b service, no editing, no KPIs.
import { useEffect, useMemo, useState } from "react";
import { Link, useLocation, useParams } from "react-router-dom";
import { CheckCircle2, Hammer, Loader2 } from "lucide-react";
import PageHeader from "../../components/common/PageHeader.tsx";
import * as ui from "../../components/common/uiClasses.ts";
import { ROUTES } from "../../utils/app/navigation.ts";
import { OBJECTIVE_LABELS } from "../../utils/line-balancing/optimizer/objectives.ts";
import { browserLayoutService } from "../../services/line-balancing/layoutDocument.service.ts";
import type { LoadedDocument } from "../../types/pre-production/lineBalancingUi.types.ts";

const originText = (kind: string) => (kind in OBJECTIVE_LABELS ? `AI Suggest: ${OBJECTIVE_LABELS[kind as keyof typeof OBJECTIVE_LABELS]}` : kind === "manual" ? "Manual start" : kind);

export default function LayoutBoard() {
  const { id = "" } = useParams();
  const location = useLocation();
  const service = useMemo(() => browserLayoutService(), []);
  const [loaded, setLoaded] = useState<{ ok: true; value: LoadedDocument } | { ok: false; message: string } | null>(null);

  useEffect(() => {
    let alive = true;
    setLoaded(null);
    void service.get(id).then((r) => alive && setLoaded(r.ok ? { ok: true, value: r.value } : { ok: false, message: r.error.message }));
    return () => {
      alive = false;
    };
  }, [id, service]);

  const justCreated = (location.state as { createdFrom?: string } | null)?.createdFrom;

  return (
    <>
      <PageHeader title={ROUTES.board.title} description={ROUTES.board.description} />
      {loaded === null && <p className="flex items-center gap-2 text-sm text-gray-500" role="status"><Loader2 size={16} className="animate-spin" aria-hidden /> Loading layout…</p>}
      {loaded && !loaded.ok && (
        <div className={ui.notice.error} role="alert">
          <p>{loaded.message}</p>
          <p className="mt-2"><Link className="underline" to={ROUTES.newLayout.path}>Create a new layout</Link> · <Link className="underline" to={ROUTES.settings.path}>Rules &amp; settings → Data &amp; backup</Link></p>
        </div>
      )}
      {loaded?.ok && (() => {
        const d = loaded.value.doc;
        return (
          <div className="space-y-4">
            {justCreated && (
              <p className={`flex gap-2 ${ui.notice.ok}`} role="status">
                <CheckCircle2 size={16} className="mt-0.5 shrink-0" aria-hidden /> Saved as a draft in this browser.{d.origin.kind !== "manual" && " The other AI Suggest alternatives were not saved."}
              </p>
            )}
            <section className={`${ui.card} p-4`} aria-label="Saved layout">
              <dl className="grid gap-3 text-sm sm:grid-cols-2 lg:grid-cols-4">
                {[
                  ["Name", d.name],
                  ["Version", `v${d.versionNo} (${d.status}${loaded.value.archived ? ", archived" : ""})`],
                  ["Origin", originText(d.origin.kind)],
                  ["Style", d.styleLabel],
                  ["Line", d.lineId],
                  ["Workstations", String(d.layout.workstations.length)],
                  ["Created", new Date(d.createdAt).toLocaleString()],
                  ["Version id", d.versionId],
                ].map(([k, v]) => (
                  <div key={k} className="min-w-0">
                    <dt className="text-xs text-gray-500 dark:text-gray-400">{k}</dt>
                    <dd className="break-all font-medium">{v}</dd>
                  </div>
                ))}
              </dl>
              {d.changeLog.length > 0 && (
                <p className="mt-3 border-t border-gray-100 pt-3 text-xs text-gray-600 dark:border-gray-800 dark:text-gray-300">History: {d.changeLog.map((e) => e.message).join(" · ")}</p>
              )}
            </section>
            <p className={`flex gap-2 ${ui.notice.info}`}>
              <Hammer size={16} className="mt-0.5 shrink-0" aria-hidden /> The workstation board (manual editing, live KPIs, drag-and-drop) arrives in Phase 4d. This layout will open there.
            </p>
            <p className="text-sm"><Link className="text-[#7367f0] underline" to={ROUTES.newLayout.path}>Create another layout</Link> · <Link className="text-[#7367f0] underline" to={ROUTES.settings.path}>Rules &amp; settings → Data &amp; backup</Link></p>
          </div>
        );
      })()}
    </>
  );
}
