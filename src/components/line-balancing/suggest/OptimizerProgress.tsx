import { useEffect, useState } from "react";
import { Ban, XCircle } from "lucide-react";
import Spinner from "../../common/Spinner.tsx";
import * as ui from "../../common/uiClasses.ts";
import { formatElapsed } from "../../../utils/line-balancing/kpiFormat.ts";
import type { OptimizerState } from "../../../services/line-balancing/optimizerClient.ts";

/** Running / cancelled / failed / blocked states of the AI Suggest worker. */
export default function OptimizerProgress({ state, onCancel, onRetry }: { state: OptimizerState; onCancel: () => void; onRetry: () => void }) {
  const running = state.status === "running";
  const [started, setStarted] = useState(() => performance.now());
  const [now, setNow] = useState(() => performance.now());
  const requestId = running ? state.requestId : null;
  useEffect(() => {
    if (requestId === null) return;
    const t0 = performance.now();
    setStarted(t0);
    setNow(t0);
    const timer = setInterval(() => setNow(performance.now()), 100);
    return () => clearInterval(timer);
  }, [requestId]);

  if (state.status === "running") {
    return (
      <div className={`${ui.card} p-4`} role="status" aria-live="polite" aria-label="AI Suggest progress">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2 text-sm font-medium">
            <Spinner size="sm" className="text-[#7367f0]" />
            {state.completed < state.total ? `Objective ${state.completed + 1} of ${state.total}` : "Comparing the alternatives and checking which rules limit balance"}
            <span className="font-normal text-gray-500 dark:text-gray-400">· {formatElapsed(now - started)}</span>
          </div>
          <button type="button" className={ui.buttonSecondary} onClick={onCancel}>
            <Ban size={14} aria-hidden /> Cancel
          </button>
        </div>
        <div className="mt-3 h-2 overflow-hidden rounded bg-gray-100 dark:bg-gray-800" role="progressbar" aria-valuemin={0} aria-valuemax={state.total} aria-valuenow={state.completed} aria-label="Objectives finished">
          <div className="h-full bg-[#7367f0] transition-[width] duration-200" style={{ width: `${(state.completed / state.total) * 100}%` }} />
        </div>
        {state.finishedLabels.length > 0 && <p className="mt-2 text-xs text-gray-600 dark:text-gray-300">Finished: {state.finishedLabels.join(" · ")}</p>}
        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">Runs in a background worker; the page stays usable. Changing an input now makes this result out of date.</p>
      </div>
    );
  }
  if (state.status === "cancelled") {
    return (
      <div className={`flex flex-wrap items-center justify-between gap-2 ${ui.notice.warn}`} role="status">
        <span>Cancelled. No results were kept.</span>
        <button type="button" className={ui.buttonSecondary} onClick={onRetry}>Run again</button>
      </div>
    );
  }
  if (state.status === "failed") {
    return (
      <div className={`flex flex-wrap items-center justify-between gap-2 ${ui.notice.error}`} role="alert">
        <span className="flex items-start gap-2"><XCircle size={16} className="mt-0.5 shrink-0" aria-hidden /> {state.message}</span>
        <button type="button" className={ui.buttonSecondary} onClick={onRetry}>Try again</button>
      </div>
    );
  }
  if (state.status === "blocked") {
    return (
      <div className={ui.notice.error} role="alert">
        <p className="font-semibold">AI Suggest is blocked until these are resolved:</p>
        <ul className="list-disc pl-5">{state.issues.map((i) => <li key={i.message}>{i.message}</li>)}</ul>
      </div>
    );
  }
  return null;
}
