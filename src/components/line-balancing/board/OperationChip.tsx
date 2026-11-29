import { GripVertical } from "lucide-react";
import MoveToMenu, { type MenuItem } from "./MoveToMenu.tsx";
import { useBoard } from "./BoardInteraction.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { formatKpi, formatNumber } from "../../../utils/line-balancing/kpiFormat.ts";
import type { ChipView } from "../../../utils/line-balancing/board/boardSelectors.ts";
import type { Workstation } from "../../../types/pre-production/lineBalancing.types.ts";

const SOURCE_LABEL = { history: "history", machineSkill: "machine skill", standard: "standard 100 %" } as const;

/** One assigned (draggable) or support operation on a workstation card. */
export default function OperationChip({ chip, ws, targets }: { chip: ChipView; ws: Workstation; targets: Workstation[] }) {
  const { editable, layoutSupportMode } = useChipContext();
  const board = useBoard();
  const id = `chip-${ws.id}-${chip.role}-${chip.seq}`;
  const assign = chip.role === "assign";
  const carried = board.source?.kind === "chip" && board.source.seq === chip.seq && board.source.fromWsId === ws.id;
  const items: MenuItem[] = assign
    ? [
        ...targets.filter((t) => t.id !== ws.id).map((t) => ({
          key: `move-${t.id}`,
          label: `Move to WS${t.no}${t.mcType ? ` (${t.mcType})` : ""}`,
          onSelect: () => board.perform({ kind: "moveOperation", seq: chip.seq, fromWsId: ws.id, toWsId: t.id }, `Moved operation ${chip.seq} from WS${ws.no} to WS${t.no}`),
        })),
        ...targets.filter((t) => t.id !== ws.id && !t.assignOps.some((r) => r.seq === chip.seq)).map((t) => ({
          key: `split-${t.id}`,
          label: `Also on WS${t.no} (split)`,
          onSelect: () => board.perform({ kind: "assignOperation", seq: chip.seq, wsId: t.id }, `Added operation ${chip.seq} to WS${t.no} as a split`),
        })),
        ...groupItems(ws, chip.seq, board),
        { key: "unassign", label: `Unassign from WS${ws.no}`, danger: true, onSelect: () => board.perform({ kind: "unassignOperation", seq: chip.seq, wsId: ws.id }, `Unassigned operation ${chip.seq} from WS${ws.no}`) },
      ]
    : [];

  return (
    <li
      className={`group flex items-start gap-1 rounded border px-1.5 py-1 text-xs ${assign ? "border-gray-200 bg-gray-50 dark:border-gray-700 dark:bg-[#111826]" : "border-dashed border-sky-300 bg-sky-50/60 dark:border-sky-500/40 dark:bg-sky-500/5"} ${carried ? "ring-2 ring-[#7367f0]" : ""}`}
      draggable={editable && assign}
      onDragStart={(e) => {
        e.dataTransfer.effectAllowed = "copyMove";
        e.dataTransfer.setData("text/plain", `op ${chip.seq}`);
        board.startDrag({ kind: "chip", seq: chip.seq, fromWsId: ws.id });
      }}
      onDragEnd={board.endDrag}
    >
      {editable && assign && (
        <input
          type="checkbox"
          className="mt-0.5 h-3 w-3 accent-[#7367f0]"
          checked={board.isChipSelected(ws.id, chip.seq)}
          onChange={() => board.toggleChip(ws.id, chip.seq)}
          aria-label={`Select operation ${chip.seq} on WS${ws.no}`}
        />
      )}
      {editable && assign ? (
        <button
          id={id}
          type="button"
          className="flex min-w-0 flex-1 cursor-grab items-start gap-1 text-left focus:outline-none focus-visible:ring-2 focus-visible:ring-[#7367f0]"
          aria-label={`Operation ${chip.seq} ${chip.operation} on WS${ws.no}. Press Space to pick up and move.`}
          onKeyDown={(e) => {
            if (e.key === " " || e.key === "Enter") {
              e.preventDefault();
              board.grab({ kind: "chip", seq: chip.seq, fromWsId: ws.id }, id);
            }
          }}
        >
          <GripVertical size={12} className="mt-0.5 shrink-0 text-gray-400" aria-hidden />
          <ChipBody chip={chip} supportMode={layoutSupportMode} />
        </button>
      ) : (
        <div className="min-w-0 flex-1"><ChipBody chip={chip} supportMode={layoutSupportMode} /></div>
      )}
      {editable && assign && <MoveToMenu label={`Move operation ${chip.seq}`} items={items} />}
    </li>
  );
}

function ChipBody({ chip, supportMode }: { chip: ChipView; supportMode: "minutes" | "pcs" }) {
  return (
    <span className="min-w-0">
      <span className="font-mono font-semibold">{chip.seq}</span> <span className="break-words">{chip.operation}</span>
      <span className="block text-[11px] text-gray-500 dark:text-gray-400">
        {chip.role === "assign"
          ? <>SMV {formatNumber(chip.effectiveSmv, 3)} · {formatKpi("minutes", chip.allocatedMinutes)}</>
          : <>support {supportMode === "pcs" ? `${formatNumber(chip.supportPcs, 0)} pcs` : `${formatNumber(chip.supportMin, 2)} min`} · {formatKpi("minutes", chip.allocatedMinutes)}</>}
        {chip.performanceSource && <> · {SOURCE_LABEL[chip.performanceSource]}{chip.performanceSource === "history" ? ` (${chip.sampleCount})` : ""}</>}
      </span>
      {chip.splitWith.length > 0 && <span className="mr-1 inline-block rounded bg-amber-100 px-1 text-[10px] font-semibold text-amber-800 dark:bg-amber-500/15 dark:text-amber-300">split · WS{chip.splitWith.join(", WS")}</span>}
      {chip.groupLabel && <span className="inline-block rounded bg-violet-100 px-1 text-[10px] font-semibold text-violet-800 dark:bg-violet-500/15 dark:text-violet-300">group {chip.groupLabel}</span>}
    </span>
  );
}

/** Ungroup the chip's group (one undo step). */
function groupItems(ws: Workstation, seq: number, board: ReturnType<typeof useBoard>): MenuItem[] {
  const g = ws.groups.assign.find((x) => x.seqs.includes(seq));
  if (!g) return [];
  const name = g.groupName ?? g.gid;
  return [{ key: `ungroup-${g.gid}`, label: `Ungroup "${name}"`, onSelect: () => board.perform({ kind: "ungroupOperations", wsId: ws.id, section: "assign", gid: g.gid }, `Ungrouped ${name} on WS${ws.no}`) }];
}

function useChipContext() {
  const { editable, doc } = useLayoutEditor();
  return { editable, layoutSupportMode: doc.layout.settings.supportMode };
}
