// Board interaction state (Phase 4d-2): native drag-and-drop, the keyboard
// pick-up / drop alternative, selection, drag-over engine previews (D5) and
// screen-reader announcements. Every change goes through `perform`, which
// dispatches an existing pure edit (or batch) to the 4b reducer.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { planDrop, previewEdit, EMPTY_SELECTION, type BoardSelection, type DragSource, type DropPreview } from "../../../utils/line-balancing/board/boardEdits.ts";
import { applyPlacementRules } from "../../../utils/line-balancing/board/placementRules.ts";
import type { LayoutEdit } from "../../../utils/line-balancing/layoutEdits.ts";

/** Which side drawer is open (Phase 4d-3). */
export type DrawerState =
  | { kind: "ws"; wsId: string; focus?: "assign" | "support" }
  | { kind: "support"; wsId: string }
  | { kind: "settings" }
  | { kind: "renumber" }
  // Phase 4d-4
  | { kind: "operator"; wsId: string; scope?: "ws" | "group" }
  | { kind: "merge"; preselect?: string[] }
  | { kind: "group"; wsId: string; section?: "assign" | "support"; preselect?: number[] }
  | { kind: "splitAv"; wsId: string }
  | null;

interface Hover {
  wsId: string;
  copy: boolean;
}

interface BoardInteraction {
  /** What is being dragged (mouse) or carried (keyboard). */
  source: DragSource | null;
  keyboardGrab: boolean;
  hover: Hover | null;
  preview: { wsId: string; plan: ReturnType<typeof planDrop>; result: DropPreview | null } | null;
  selection: BoardSelection;
  chooseSource: { seq: number; fromWsIds: string[]; targetWsId: string } | null;
  announcement: string;
  startDrag: (source: DragSource) => void;
  endDrag: () => void;
  setHover: (hover: Hover | null) => void;
  drop: (targetWsId: string, copy: boolean) => void;
  /** Same as a drop, for an explicit source (Move-to menus). */
  dropFrom: (source: DragSource, targetWsId: string, copy: boolean) => void;
  grab: (source: DragSource, returnFocusId: string) => void;
  cancelGrab: () => void;
  resolveChoice: (fromWsId: string | null) => void;
  perform: (edit: LayoutEdit, description: string) => boolean;
  toggleChip: (wsId: string, seq: number) => void;
  toggleOp: (seq: number) => void;
  clearSelection: () => void;
  isChipSelected: (wsId: string, seq: number) => boolean;
  announce: (text: string) => void;
  drawer: DrawerState;
  openDrawer: (d: Exclude<DrawerState, null>) => void;
  closeDrawer: () => void;
  /** Workstation pending removal confirmation (E3). */
  removing: string | null;
  setRemoving: (wsId: string | null) => void;
}

const Ctx = createContext<BoardInteraction | null>(null);

export function BoardInteractionProvider({ children }: { children: ReactNode }) {
  const { doc, evaluation, edit, editable, reject } = useLayoutEditor();
  const helperTypes = doc.context.helperMachineTypes;
  const [source, setSource] = useState<DragSource | null>(null);
  const [keyboardGrab, setKeyboardGrab] = useState(false);
  const [hover, setHover] = useState<Hover | null>(null);
  const [selection, setSelection] = useState<BoardSelection>(EMPTY_SELECTION);
  const [chooseSource, setChooseSource] = useState<BoardInteraction["chooseSource"]>(null);
  const [announcement, setAnnouncement] = useState("");
  const [drawer, setDrawer] = useState<DrawerState>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const returnFocus = useRef<string | null>(null);

  const announce = useCallback((text: string) => setAnnouncement(text), []);

  /** Placement rules (nidle-react parity), then the engine pre-check (reason + new errors), then dispatch; returns whether it applied. */
  const perform = useCallback(
    (requested: LayoutEdit, description: string) => {
      if (!editable) return false;
      const guarded = applyPlacementRules(doc.layout, requested, helperTypes);
      if (!guarded.ok) {
        announce(`Not changed: ${guarded.reason}`);
        reject("PLACEMENT_RULE", guarded.reason);
        return false;
      }
      const e = guarded.edit;
      const p = previewEdit(doc, evaluation, e);
      if (!p.ok) {
        announce(`Not changed: ${p.reason}`);
        edit(e); // the reducer records the same reason as lastError for the visible notice
        return false;
      }
      edit(e);
      const n = p.newErrors.length;
      announce(`${description}.${n > 0 ? ` ${n} new engine error${n === 1 ? "" : "s"}: ${p.newErrors.map((w) => w.message).join(" ")}` : ""}`);
      return true;
    },
    [announce, doc, edit, editable, evaluation, helperTypes, reject],
  );

  const endDrag = useCallback(() => {
    setSource(null);
    setHover(null);
    setKeyboardGrab(false);
  }, []);

  const dropFrom = useCallback(
    (s: DragSource, targetWsId: string, copy: boolean) => {
      const plan = planDrop(doc.layout, s, targetWsId, copy);
      if (plan.kind === "edit") perform(plan.edit, plan.description);
      else if (plan.kind === "chooseSource") setChooseSource({ seq: plan.seq, fromWsIds: plan.fromWsIds, targetWsId });
      else announce(`Not changed: ${plan.reason}`);
    },
    [announce, doc.layout, perform],
  );

  const drop = useCallback(
    (targetWsId: string, copy: boolean) => {
      if (!source) return;
      dropFrom(source, targetWsId, copy);
      const wasKeyboard = keyboardGrab;
      const back = returnFocus.current;
      endDrag();
      // Keyboard drop: focus follows the operation to its new card (else the original chip, else the target card).
      if (wasKeyboard) {
        const candidates = [`chip-${targetWsId}-assign-${source.seq}`, back, `ws-card-${targetWsId}`];
        setTimeout(() => {
          for (const id of candidates) {
            const el = id ? document.getElementById(id) : null;
            if (el) return el.focus();
          }
        }, 0);
      }
    },
    [dropFrom, endDrag, keyboardGrab, source],
  );

  const grab = useCallback(
    (s: DragSource, returnFocusId: string) => {
      if (!editable) return;
      returnFocus.current = returnFocusId;
      setSource(s);
      setKeyboardGrab(true);
      // 4d-6: start on the chip's own workstation, so the first arrow moves to its neighbour.
      const start = s.kind === "chip" ? doc.layout.workstations.find((w) => w.id === s.fromWsId) : undefined;
      const first = start ?? [...doc.layout.workstations].sort((a, b) => a.no - b.no)[0];
      if (first) setHover({ wsId: first.id, copy: false });
      announce(`Picked up operation ${s.seq}. Arrow keys choose a workstation, Enter drops (Ctrl+Enter adds as a split), Escape cancels.`);
    },
    [announce, doc.layout.workstations, editable],
  );

  const cancelGrab = useCallback(() => {
    const back = returnFocus.current;
    endDrag();
    announce("Move cancelled.");
    if (back) setTimeout(() => document.getElementById(back)?.focus(), 0);
  }, [announce, endDrag]);

  // Keyboard grab: focus follows the chosen target card.
  useEffect(() => {
    if (keyboardGrab && hover) document.querySelector<HTMLElement>(`[data-drop-target="${CSS.escape(hover.wsId)}"]`)?.focus();
  }, [keyboardGrab, hover]);

  const resolveChoice = useCallback(
    (fromWsId: string | null) => {
      const c = chooseSource;
      setChooseSource(null);
      if (!c || !fromWsId) return;
      const from = doc.layout.workstations.find((w) => w.id === fromWsId);
      const to = doc.layout.workstations.find((w) => w.id === c.targetWsId);
      perform({ kind: "moveOperation", seq: c.seq, fromWsId, toWsId: c.targetWsId }, `Moved operation ${c.seq} from WS${from?.no} to WS${to?.no}`);
    },
    [chooseSource, doc.layout.workstations, perform],
  );

  // D5: one trial evaluation per (source, target, copy) — not per mouse move.
  const preview = useMemo(() => {
    if (!source || !hover) return null;
    const planned = planDrop(doc.layout, source, hover.wsId, hover.copy);
    const guarded = planned.kind === "edit" ? applyPlacementRules(doc.layout, planned.edit, helperTypes) : null;
    const plan: ReturnType<typeof planDrop> =
      planned.kind !== "edit" || !guarded ? planned : guarded.ok ? { ...planned, edit: guarded.edit } : { kind: "none", reason: guarded.reason };
    return { wsId: hover.wsId, plan, result: plan.kind === "edit" ? previewEdit(doc, evaluation, plan.edit) : null };
  }, [doc, evaluation, helperTypes, hover, source]);

  // Keep the selection consistent with the document (undo / redo / edits).
  useEffect(() => {
    setSelection((s) => {
      const chips = s.chips.filter((c) => doc.layout.workstations.some((w) => w.id === c.wsId && w.assignOps.some((r) => r.seq === c.seq)));
      const ops = s.ops.filter((seq) => doc.layout.ob.some((o) => o.seq === seq));
      return chips.length === s.chips.length && ops.length === s.ops.length ? s : { chips, ops };
    });
  }, [doc.layout]);

  const value: BoardInteraction = {
    source,
    keyboardGrab,
    hover,
    preview,
    selection,
    chooseSource,
    announcement,
    startDrag: (s) => editable && setSource(s),
    endDrag,
    setHover,
    drop,
    dropFrom,
    grab,
    cancelGrab,
    resolveChoice,
    perform,
    toggleChip: (wsId, seq) =>
      setSelection((s) => {
        const has = s.chips.some((c) => c.wsId === wsId && c.seq === seq);
        return { ...s, chips: has ? s.chips.filter((c) => !(c.wsId === wsId && c.seq === seq)) : [...s.chips, { wsId, seq }] };
      }),
    toggleOp: (seq) => setSelection((s) => ({ ...s, ops: s.ops.includes(seq) ? s.ops.filter((x) => x !== seq) : [...s.ops, seq] })),
    clearSelection: () => setSelection(EMPTY_SELECTION),
    isChipSelected: (wsId, seq) => selection.chips.some((c) => c.wsId === wsId && c.seq === seq),
    announce,
    drawer,
    openDrawer: setDrawer,
    closeDrawer: () => setDrawer(null),
    removing,
    setRemoving,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useBoard(): BoardInteraction {
  const v = useContext(Ctx);
  if (!v) throw new Error("useBoard must be used inside BoardInteractionProvider");
  return v;
}
