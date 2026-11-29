// Workstation board (Phase 4d-1 / 4d-2). Every value shown comes from the
// audited engine through the shared editor context; every change is a pure
// Phase 4b edit (or atomic batch) dispatched to the undoable reducer.
import { Keyboard } from "lucide-react";
import BoardHeader from "../../components/line-balancing/board/BoardHeader.tsx";
import KpiStrip from "../../components/line-balancing/board/KpiStrip.tsx";
import EditorNotices from "../../components/line-balancing/board/EditorNotices.tsx";
import WorkstationGrid from "../../components/line-balancing/board/WorkstationGrid.tsx";
import ConstraintPanel from "../../components/line-balancing/board/ConstraintPanel.tsx";
import OBTable from "../../components/line-balancing/board/OBTable.tsx";
import BulkBar from "../../components/line-balancing/board/BulkBar.tsx";
import { ChooseSourceDialog, ConflictDialog } from "../../components/line-balancing/board/BoardDialogs.tsx";
import { BoardInteractionProvider, useBoard } from "../../components/line-balancing/board/BoardInteraction.tsx";
import { useLayoutEditor } from "../../contexts/LayoutEditorContext.tsx";
import { useBoardShortcuts } from "../../hooks/useBoardShortcuts.ts";
import WorkstationToolbar from "../../components/line-balancing/board/WorkstationToolbar.tsx";
import RemoveWorkstationDialog from "../../components/line-balancing/board/RemoveWorkstationDialog.tsx";
import WorkstationDrawer from "../../components/line-balancing/drawers/WorkstationDrawer.tsx";
import SupportDrawer from "../../components/line-balancing/drawers/SupportDrawer.tsx";
import SettingsDrawer from "../../components/line-balancing/drawers/SettingsDrawer.tsx";
import RenumberDrawer from "../../components/line-balancing/drawers/RenumberDrawer.tsx";
import OperatorPicker from "../../components/line-balancing/drawers/OperatorPicker.tsx";
import MergeDrawer from "../../components/line-balancing/drawers/MergeDrawer.tsx";
import GroupDrawer from "../../components/line-balancing/drawers/GroupDrawer.tsx";
import SplitAvDrawer from "../../components/line-balancing/drawers/SplitAvDrawer.tsx";
import { LINE_BALANCING_DATASET } from "../../static-data/line-balancing/index.ts";

function Announcer() {
  const { announcement } = useBoard();
  return <p className="sr-only" role="status" aria-live="polite" aria-atomic="true">{announcement}</p>;
}

function KeyboardHelp() {
  return (
    <details className="text-xs text-gray-600 dark:text-gray-300">
      <summary className="inline-flex cursor-pointer items-center gap-1"><Keyboard size={14} aria-hidden /> Keyboard</summary>
      <ul className="mt-1 list-disc space-y-0.5 pl-5">
        <li>Focus an operation, press <kbd>Space</kbd> to pick it up; <kbd>←</kbd>/<kbd>→</kbd> choose a workstation; <kbd>Enter</kbd> drops (<kbd>Ctrl</kbd>+<kbd>Enter</kbd> adds it as a split); <kbd>Esc</kbd> cancels.</li>
        <li>Every operation and OB row also has a menu (⋯) with Move / Split / Unassign.</li>
        <li><kbd>Ctrl</kbd>+<kbd>Z</kbd> undo · <kbd>Ctrl</kbd>+<kbd>Shift</kbd>+<kbd>Z</kbd> or <kbd>Ctrl</kbd>+<kbd>Y</kbd> redo · <kbd>Ctrl</kbd>+<kbd>S</kbd> save (not while typing in a field).</li>
      </ul>
    </details>
  );
}

function Drawers() {
  const { drawer } = useBoard();
  if (!drawer) return null;
  switch (drawer.kind) {
    case "ws": return <WorkstationDrawer key={drawer.wsId} wsId={drawer.wsId} {...(drawer.focus ? { focus: drawer.focus } : {})} />;
    case "support": return <SupportDrawer key={drawer.wsId} wsId={drawer.wsId} />;
    case "settings": return <SettingsDrawer />;
    case "renumber": return <RenumberDrawer />;
    case "operator": return <OperatorPicker key={`${drawer.wsId}-${drawer.scope ?? ""}`} wsId={drawer.wsId} {...(drawer.scope ? { initialScope: drawer.scope } : {})} />;
    case "merge": return <MergeDrawer {...(drawer.preselect ? { preselect: drawer.preselect } : {})} />;
    case "group": return <GroupDrawer key={drawer.wsId} wsId={drawer.wsId} {...(drawer.section ? { section: drawer.section } : {})} {...(drawer.preselect ? { preselect: drawer.preselect } : {})} />;
    case "splitAv": return <SplitAvDrawer key={drawer.wsId} wsId={drawer.wsId} />;
  }
}

function Board() {
  const ed = useLayoutEditor();
  useBoardShortcuts(ed.editable, { undo: ed.undo, redo: ed.redo, save: () => void (ed.dirty && ed.save()) });
  return (
    <div className="space-y-4">
      <BoardHeader />
      <EditorNotices />
      <KpiStrip />
      {ed.editable && <KeyboardHelp />}
      <WorkstationToolbar />
      <datalist id="machine-types-toolbar">{LINE_BALANCING_DATASET.machineTypes.map((m) => <option key={m.code} value={m.code}>{m.name}</option>)}</datalist>
      <BulkBar />
      <div className="grid gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <div className="min-w-0"><WorkstationGrid /></div>
        <div className="min-w-0 xl:sticky xl:top-16 xl:max-h-[calc(100vh-5rem)] xl:overflow-y-auto"><ConstraintPanel /></div>
      </div>
      <OBTable />
      <Drawers />
      <RemoveWorkstationDialog />
      <ChooseSourceDialog />
      <ConflictDialog />
      <Announcer />
    </div>
  );
}

export default function LayoutBoard() {
  return (
    <BoardInteractionProvider>
      <Board />
    </BoardInteractionProvider>
  );
}
