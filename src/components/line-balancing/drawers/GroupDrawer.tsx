// Group operations (Phase 4d-4, F6): ≥ 2 ungrouped operations of one section,
// optional name (kept as typed) and an optional part from those operations'
// OB parts. Groups are organisational: calculations do not change.
import { useMemo, useState } from "react";
import Drawer from "./Drawer.tsx";
import { useBoard } from "../board/BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { groupPartOptions } from "../../../utils/line-balancing/board/mergeActions.ts";
import * as ui from "../../common/uiClasses.ts";
import type { SectionKind } from "../../../types/pre-production/lineBalancingUi.types.ts";

export default function GroupDrawer({ wsId, section: initialSection, preselect }: { wsId: string; section?: SectionKind; preselect?: number[] }) {
  const ed = useLayoutEditor();
  const board = useBoard();
  const ws = ed.doc.layout.workstations.find((w) => w.id === wsId);
  const [section, setSection] = useState<SectionKind>(initialSection ?? "assign");
  const [picked, setPicked] = useState<number[]>(preselect ?? []);
  const [name, setName] = useState("");
  const [partKey, setPartKey] = useState("");
  const parts = useMemo(() => (ws ? groupPartOptions(ed.doc.layout, picked) : []), [ed.doc.layout, picked, ws]);
  if (!ws) return null;
  const refs = section === "assign" ? ws.assignOps : ws.supportOps;
  const groups = ws.groups[section];
  const opName = new Map(ed.doc.layout.ob.map((o) => [o.seq, o.operation]));
  const ungrouped = refs.filter((r) => r.groupId === null && !groups.some((g) => g.seqs.includes(r.seq)));
  const keyOf = (p: { id?: number | null; partName?: string | null }) => `${p.id ?? ""}|${p.partName ?? ""}`;
  const part = parts.find((p) => keyOf(p) === partKey);
  const word = section === "assign" ? "assigned" : "support";

  const create = () => {
    const edit = { kind: "groupOperations" as const, wsId, section, seqs: picked, ...(name !== "" ? { groupName: name } : {}), ...(part ? { part } : {}) };
    if (board.perform(edit, `Grouped operations ${picked.join(", ")} on WS${ws.no}`)) {
      setPicked([]);
      setName("");
      setPartKey("");
    }
  };

  return (
    <Drawer title={`Operation groups on WS${ws.no}`} subtitle="Groups organise operations; they do not change any calculation." onClose={board.closeDrawer}>
      <fieldset className="flex gap-4 text-sm">
        <legend className="mb-1 text-xs font-semibold text-gray-600 dark:text-gray-300">Section</legend>
        {(["assign", "support"] as SectionKind[]).map((s) => (
          <label key={s} className="flex items-center gap-1.5"><input type="radio" name="group-section" className="accent-[#7367f0]" checked={section === s} onChange={() => { setSection(s); setPicked([]); setPartKey(""); }} /> {s === "assign" ? "Assigned" : "Support"}</label>
        ))}
      </fieldset>

      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Existing groups ({groups.length})</h3>
        {groups.length === 0 && <p className="text-xs text-gray-500">None in the {word} section.</p>}
        <ul className="space-y-1">
          {groups.map((g) => (
            <li key={g.gid} className="flex items-center justify-between gap-2 rounded border border-gray-200 px-2 py-1 text-sm dark:border-gray-700">
              <span>{g.groupName ?? g.gid}{g.part?.partName ? ` · ${g.part.partName}` : ""} <span className="text-xs text-gray-500">ops {g.seqs.join(", ")}</span></span>
              {ed.editable && <button type="button" className="text-xs text-rose-700 underline dark:text-rose-300" onClick={() => board.perform({ kind: "ungroupOperations", wsId, section, gid: g.gid }, `Ungrouped ${g.groupName ?? g.gid} on WS${ws.no}`)}>Ungroup</button>}
            </li>
          ))}
        </ul>
      </section>

      {ed.editable && (
        <section className="space-y-3">
          <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">New group</h3>
          {ungrouped.length < 2 ? <p className="text-xs text-gray-500">At least two ungrouped operations are needed in the {word} section.</p> : (
            <fieldset>
              <legend className="sr-only">Operations</legend>
              {ungrouped.map((r) => (
                <label key={r.seq} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" className="accent-[#7367f0]" checked={picked.includes(r.seq)} onChange={() => { setPicked((p) => (p.includes(r.seq) ? p.filter((x) => x !== r.seq) : [...p, r.seq])); setPartKey(""); }} />
                  <b className="font-mono">{r.seq}</b> {opName.get(r.seq)}
                </label>
              ))}
            </fieldset>
          )}
          <div>
            <label htmlFor="group-name" className={ui.label}>Name (optional)</label>
            <input id="group-name" className={ui.input} value={name} onChange={(e) => setName(e.target.value)} />
          </div>
          <div>
            <label htmlFor="group-part" className={ui.label}>Part (optional)</label>
            <select id="group-part" className={ui.input} value={partKey} onChange={(e) => setPartKey(e.target.value)} disabled={parts.length === 0}>
              <option value="">None</option>
              {parts.map((p) => <option key={keyOf(p)} value={keyOf(p)}>{p.partName}</option>)}
            </select>
            <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">Only the parts of the chosen operations (from the OB).</p>
          </div>
          <button type="button" className={ui.buttonPrimary} disabled={picked.length < 2} onClick={create}>Group {picked.length >= 2 ? `operations ${picked.join(", ")}` : ""}</button>
        </section>
      )}
    </Drawer>
  );
}
