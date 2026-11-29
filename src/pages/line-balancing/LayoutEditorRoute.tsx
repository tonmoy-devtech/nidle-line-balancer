// Parent route /layouts/:id (Phase 4d, D12): loads the version once and keeps
// its editor state for every child view (board now; saved-layout AI Suggest in
// 4d-5). Unsaved edits are protected by a leave guard.
import { useEffect, useMemo, useState } from "react";
import { Link, Outlet, useBlocker, useParams } from "react-router-dom";
import { Loader2 } from "lucide-react";
import PageHeader from "../../components/common/PageHeader.tsx";
import * as ui from "../../components/common/uiClasses.ts";
import { LayoutEditorProvider, useLayoutEditor } from "../../contexts/LayoutEditorContext.tsx";
import { browserLayoutService } from "../../services/line-balancing/layoutDocument.service.ts";
import { ROUTES } from "../../utils/app/navigation.ts";
import type { LoadedDocument } from "../../types/pre-production/lineBalancingUi.types.ts";

function LeaveGuard() {
  const { dirty, loaded, leaveAllowed } = useLayoutEditor();
  const prefix = `/layouts/${encodeURIComponent(loaded.doc.versionId)}/`;
  const blocker = useBlocker(({ currentLocation, nextLocation }) => dirty && !leaveAllowed.current && !nextLocation.pathname.startsWith(prefix) && currentLocation.pathname !== nextLocation.pathname);
  useEffect(() => {
    if (blocker.state !== "blocked") return;
    if (window.confirm("This layout has unsaved changes. Leave without saving?")) blocker.proceed();
    else blocker.reset();
  }, [blocker]);
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);
  return null;
}

export default function LayoutEditorRoute() {
  const { id = "" } = useParams();
  const service = useMemo(() => browserLayoutService(), []);
  const [state, setState] = useState<{ id: string; result: { ok: true; value: LoadedDocument } | { ok: false; message: string; details: string[] } } | null>(null);

  useEffect(() => {
    let alive = true;
    void service.get(id).then((r) => {
      if (!alive) return;
      setState({ id, result: r.ok ? { ok: true, value: r.value } : { ok: false, message: r.error.message, details: r.error.details } });
    });
    return () => {
      alive = false;
    };
  }, [id, service]);

  if (!state || state.id !== id) {
    return <p className="flex items-center gap-2 py-16 text-sm text-gray-500" role="status"><Loader2 size={16} className="animate-spin" aria-hidden /> Loading layout…</p>;
  }
  if (!state.result.ok) {
    return (
      <>
        <PageHeader title={ROUTES.board.title} />
        <div className={ui.notice.error} role="alert">
          <p>{state.result.message}</p>
          {state.result.details.length > 0 && <ul className="mt-1 list-disc pl-5 text-xs">{state.result.details.slice(0, 5).map((d) => <li key={d}>{d}</li>)}</ul>}
          <p className="mt-2"><Link className="underline" to={ROUTES.newLayout.path}>Create a new layout</Link> · <Link className="underline" to={ROUTES.settings.path}>Rules &amp; settings → Data &amp; backup</Link></p>
        </div>
      </>
    );
  }
  return (
    <LayoutEditorProvider key={id} loaded={state.result.value}>
      <LeaveGuard />
      <Outlet />
    </LayoutEditorProvider>
  );
}
