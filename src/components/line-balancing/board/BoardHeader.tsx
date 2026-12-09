import { useEffect, useState } from "react";
import { BarChart3, ClipboardCheck, LayoutGrid, Pencil, Redo2, Save, Sparkles, Undo2 } from "lucide-react";
import { Link } from "react-router-dom";
import Spinner from "../../common/Spinner.tsx";
import * as ui from "../../common/uiClasses.ts";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { layoutPath } from "../../../utils/app/navigation.ts";
import { formatNumber } from "../../../utils/line-balancing/kpiFormat.ts";
import { OBJECTIVE_LABELS } from "../../../utils/line-balancing/optimizer/objectives.ts";

const originText = (kind: string) => (kind in OBJECTIVE_LABELS ? `AI Suggest: ${OBJECTIVE_LABELS[kind as keyof typeof OBJECTIVE_LABELS]}` : kind === "manual" ? "Manual start" : kind === "restore" ? "Restored / edited version" : kind);

/** Name (D18 rename), version, undo / redo, save; on the AI Suggest page only the name, status and a link back. */
export default function BoardHeader({ view = "board" }: { view?: "board" | "suggest" | "analytics" | "review" }) {
  const ed = useLayoutEditor();
  const { doc, loaded, editable, approved, evaluation } = ed;
  /** Engine F1: Σ SMV of the current (possibly edited) OB, so every SMV edit shows here at once. */
  const styleSmv = evaluation.metrics.kpis.styleSmv;
  const [renaming, setRenaming] = useState(false);
  const [text, setText] = useState(doc.name);
  const [nameError, setNameError] = useState<string | null>(null);
  useEffect(() => {
    if (!renaming) setText(doc.name);
  }, [doc.name, renaming]);

  const commitRename = () => {
    if (text.trim() === "") return setNameError("Enter a layout name.");
    setNameError(null);
    ed.rename(text);
    setRenaming(false);
  };

  return (
    <header className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 flex-1">
        {renaming ? (
          <div className="flex flex-wrap items-center gap-2">
            <label className="sr-only" htmlFor="layout-name">Layout name</label>
            <input
              id="layout-name"
              autoFocus
              className={`${ui.input} w-72 max-w-full ${nameError ? ui.inputError : ""}`}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") {
                  setRenaming(false);
                  setNameError(null);
                }
              }}
              aria-invalid={!!nameError}
              aria-describedby={nameError ? "layout-name-error" : undefined}
            />
            <button type="button" className={ui.buttonPrimary} onClick={commitRename}>Rename</button>
            <button type="button" className={ui.buttonSecondary} onClick={() => { setRenaming(false); setNameError(null); }}>Cancel</button>
            {nameError && <p id="layout-name-error" className={`${ui.fieldError} w-full`}>{nameError}</p>}
          </div>
        ) : (
          <h1 className="flex flex-wrap items-center gap-2 text-xl font-bold text-gray-900 dark:text-gray-100">
            <span className="break-all">{doc.name}</span>
            {editable && (
              <button type="button" className="rounded p-1 text-gray-500 hover:bg-gray-200 dark:hover:bg-gray-700" onClick={() => setRenaming(true)} aria-label="Rename layout" title="Rename (undoable)">
                <Pencil size={14} aria-hidden />
              </button>
            )}
          </h1>
        )}
        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
          {doc.styleLabel} ·{" "}
          <span className="font-semibold text-gray-700 dark:text-gray-200" title="Total SMV of the style: sum of the operation SMVs in the Operations table">
            Total SMV <span className="font-mono">{formatNumber(styleSmv, 2)}</span> min/pc
          </span>{" "}
          · {doc.lineId} · v{doc.versionNo} ({doc.status}{loaded.archived ? ", archived" : ""}) · rev {doc.revision} · {originText(doc.origin.kind)}
          {loaded.migratedFrom !== null && ` · read from schema v${loaded.migratedFrom}`}
        </p>
      </div>
      {/* Actions stay on the right, also when they wrap below the title. */}
      <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
        {view !== "board" && ed.dirty && <span className="text-xs text-amber-700 dark:text-amber-300">Unsaved changes (save on the board)</span>}
        {view === "board" && !approved && !ed.phone && (
          <>
            <button type="button" className={ui.buttonSecondary} onClick={ed.undo} disabled={!ed.canUndo || !editable} title="Undo (Ctrl+Z)" aria-label="Undo">
              <Undo2 size={14} aria-hidden /> <span className="hidden md:inline">Undo</span>
            </button>
            <button type="button" className={ui.buttonSecondary} onClick={ed.redo} disabled={!ed.canRedo || !editable} title="Redo (Ctrl+Shift+Z / Ctrl+Y)" aria-label="Redo">
              <Redo2 size={14} aria-hidden /> <span className="hidden md:inline">Redo</span>
            </button>
            <button type="button" className={ui.buttonPrimary} onClick={() => void ed.save()} disabled={!ed.dirty || ed.saveStatus.kind === "saving"} title="Save (Ctrl+S)">
              {ed.saveStatus.kind === "saving" ? <Spinner size="xs" /> : <Save size={14} aria-hidden />}
              Save{ed.dirty ? " •" : ""}
            </button>
          </>
        )}
        {view !== "board" && (
          <Link to={layoutPath(doc.versionId, "board")} className={ui.buttonSecondary} title="Back to the workstation board">
            <LayoutGrid size={14} aria-hidden /> Board
          </Link>
        )}
        {view !== "suggest" && (
          <Link to={layoutPath(doc.versionId, "suggest")} className={ui.buttonSecondary} title="AI Suggest for this layout">
            <Sparkles size={14} aria-hidden /> AI Suggest
          </Link>
        )}
        {view !== "review" && (
          <Link to={layoutPath(doc.versionId, "review")} className={ui.buttonSecondary} title="Review and approve this version">
            <ClipboardCheck size={14} aria-hidden /> Review
          </Link>
        )}
        {view !== "analytics" && (
          <Link to={layoutPath(doc.versionId, "analytics")} className={ui.buttonSecondary} title="Charts and what-if for this layout">
            <BarChart3 size={14} aria-hidden /> Analytics
          </Link>
        )}
      </div>
    </header>
  );
}
