// Workstation details (Phase 4d-3, plan §3.1): machine, device, minutes,
// Manual SMV per section with the D9 confirmation; technical details (4d-5, D1). Every commit is one
// existing Phase 4b edit; the engine's findings show next to each value.
import { useMemo } from "react";
import { CheckCircle2, Trash2 } from "lucide-react";
import Drawer from "./Drawer.tsx";
import NumberField from "../board/NumberField.tsx";
import TextField from "../board/TextField.tsx";
import { useBoard } from "../board/BoardInteraction.tsx";
import { useRequestRemoval } from "../board/RemoveWorkstationDialog.tsx";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import MachineTypeSelect from "../board/MachineTypeSelect.tsx";
import { parseNumberText } from "../../../utils/line-balancing/fieldParsing.ts";
import { sectionManualSmv } from "../../../utils/line-balancing/layoutEdits.ts";
import { machineTypeLocked } from "../../../utils/line-balancing/board/placementRules.ts";
import { formatKpi } from "../../../utils/line-balancing/kpiFormat.ts";
import { TECH_DETAIL_FIELDS } from "../../../utils/line-balancing/techDetails.ts";
import * as ui from "../../common/uiClasses.ts";
import type { SectionKind } from "../../../types/pre-production/lineBalancingUi.types.ts";

const MSMV_CODES = new Set(["INVALID_MANUAL_SMV", "INCONSISTENT_MANUAL_SMV", "MANUAL_SMV_EXCEEDS_SECTION", "ZERO_SECTION_SMV"]);
const MINUTE_CODES = new Set(["INVALID_AVAILABLE_MINUTES", "AVAILABLE_MINUTES_EXCEED_HOUR", "INVALID_ASSIGNED_MINUTES", "ASSIGNED_EXCEEDS_AVAILABLE", "SUPPORT_EXCEEDS_AVAILABLE", "WORKSTATION_MINUTES_EXCEED_AVAILABLE", "SUPPORT_MINUTES_UNUSED", "IDLE_ASSIGN_CAPACITY"]);
const REASONS: Record<string, string> = {
  NO_AVAILABLE_MINUTES: "no available minutes",
  INVALID_ASSIGNED_MINUTES: "assigned minutes invalid",
  ASSIGNED_EXCEEDS_AVAILABLE: "assigned > available",
  SUPPORT_EXCEEDS_AVAILABLE: "support > available",
  COMBINED_EXCEEDS_AVAILABLE: "assigned + support > available",
};

export default function WorkstationDrawer({ wsId, focus }: { wsId: string; focus?: SectionKind }) {
  const ed = useLayoutEditor();
  const board = useBoard();
  const requestRemoval = useRequestRemoval();
  const ws = ed.doc.layout.workstations.find((w) => w.id === wsId);
  const metrics = ed.evaluation.metrics.workstations.find((m) => m.id === wsId) ?? null;
  const warnings = useMemo(
    () => (ws ? [...ed.evaluation.metrics.warnings, ...ed.evaluation.constraints.warnings].filter((w) => w.wsNo === ws.no) : []),
    [ed.evaluation, ws],
  );
  if (!ws) return null;
  const readOnly = !ed.editable;
  const perform = board.perform;
  const label = `WS${ws.no}`;
  const mcLocked = machineTypeLocked(ws, ed.doc.context.helperMachineTypes);
  const minuteNotes = warnings.filter((w) => MINUTE_CODES.has(w.code));
  const check = metrics?.minuteCheck;

  const msmvSection = (section: SectionKind) => {
    const refs = section === "assign" ? ws.assignOps : ws.supportOps;
    if (refs.length === 0) return null;
    const m = sectionManualSmv(refs);
    const applied = section === "assign" ? metrics?.assignManualSmv ?? null : metrics?.supportManualSmv ?? null;
    const word = section === "assign" ? "assigned" : "support";
    const notes = warnings.filter((w) => MSMV_CODES.has(w.code) && w.message.startsWith(`WS${ws.no} ${word}`));
    const review = ed.doc.manualSmvReviews.find((r) => r.wsId === ws.id && r.section === section);
    return (
      <div key={section} className="space-y-2 rounded-md border border-gray-200 p-3 dark:border-gray-700">
        <NumberField
          id={`msmv-${section}-${ws.id}`}
          label={`Manual SMV — ${word} section (${refs.length} operation${refs.length === 1 ? "" : "s"})`}
          unit="min/pc, section total"
          value={m.state === "set" ? m.value : m.state === "none" ? 0 : null}
          parse={(t) => parseNumberText(t, { label: "Manual SMV" })}
          onCommit={(v) => perform({ kind: "setManualSmv", wsId: ws.id, section, value: v as number }, `${label} ${word} M-SMV set to ${v}`)}
          readOnly={readOnly}
          help="0 = no override (OB SMV used). Written to every operation of the section (approved rule Q1)."
          note={
            <>
              {m.state === "inconsistent" && <p className="text-amber-800 dark:text-amber-200">The operations carry different values; enter one value for the whole section.</p>}
              {applied !== null && <p className="text-emerald-700 dark:text-emerald-300">Engine applies {applied} min/pc to this section.</p>}
              {notes.map((w, i) => <p key={i} className="text-amber-800 dark:text-amber-200">{w.message}</p>)}
            </>
          }
        />
        {review && (
          <div className={ui.notice.warn}>
            <p className="text-xs">M-SMV {review.value} was set for operations [{review.confirmedSeqs.join(", ")}]; the section now holds [{review.currentSeqs.join(", ")}].</p>
            {!readOnly && (
              <div className="mt-2 flex flex-wrap gap-2">
                <button type="button" className={ui.buttonPrimary} onClick={() => ed.confirmManualSmv(ws.id, section)}>
                  <CheckCircle2 size={14} aria-hidden /> Confirm {review.value}
                </button>
                <span className="self-center text-xs">or enter a replacement above.</span>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <Drawer title={`Workstation ${ws.no}`} subtitle={readOnly ? "Read-only" : "Changes apply on Enter or when leaving a field; each is one undo step."} onClose={board.closeDrawer} initialFocusId={focus ? `msmv-${focus}-${ws.id}` : undefined}>
      <section className="grid gap-3 sm:grid-cols-2">
        {readOnly || mcLocked ? (
          <TextField id={`mc-${ws.id}`} label="Machine type" value={ws.mcType} readOnly help={mcLocked && !readOnly ? "Locked while the workstation holds operations (helper machines excepted). Remove its operations to change it." : undefined} onCommit={() => {}} />
        ) : (
          <div>
            <label htmlFor={`mc-${ws.id}`} className="mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300">Machine type</label>
            <MachineTypeSelect id={`mc-${ws.id}`} className="w-full" value={ws.mcType} onChange={(v) => v !== ws.mcType && perform({ kind: "setMachineType", wsId: ws.id, mcType: v }, `${label} machine set to ${v || "none"}`)} />
            <p className="mt-1 text-[11px] text-gray-500 dark:text-gray-400">Pick a master type. Set from the first assigned operation when empty.</p>
          </div>
        )}
        <div className="sm:col-span-2">
          <p className="mb-1 text-xs font-semibold text-gray-600 dark:text-gray-300">Operator</p>
          <p className="flex flex-wrap items-center gap-2 text-sm">
            <span>{ws.operator === "" ? "unstaffed" : (ed.doc.context.operators.find((o) => o.id === ws.operator)?.name ?? ws.operator) + ` (${ws.operator})`}</span>
            {!readOnly && <button type="button" className="text-xs text-[#7367f0] underline" onClick={() => board.openDrawer({ kind: "operator", wsId: ws.id })}>Change operator…</button>}
          </p>
        </div>
        <TextField id={`device-${ws.id}`} label="IoT device id" value={ws.deviceId} readOnly={readOnly} help="Not validated against NIDLE (Phase 5)." onCommit={(v) => perform({ kind: "setDevice", wsId: ws.id, deviceId: v }, `${label} device set`)} />
      </section>

      <section className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Minutes per hour</h3>
        <div className="grid gap-3 sm:grid-cols-2">
          <NumberField id={`av-${ws.id}`} label="Available" unit="min/hr" value={ws.avMin} parse={(t) => parseNumberText(t, { label: "Available minutes" })} readOnly={readOnly} onCommit={(v) => perform({ kind: "setAvailableMinutes", wsId: ws.id, minutes: v as number }, `${label} available minutes set to ${v}`)} />
          <NumberField
            id={`asgn-${ws.id}`}
            label="Assigned"
            unit="min/hr"
            value={ws.assignMin ?? null}
            parse={(t) => parseNumberText(t, { allowEmpty: true, label: "Assigned minutes" })}
            readOnly={readOnly}
            onCommit={(v) => perform({ kind: "setAssignedMinutes", wsId: ws.id, minutes: v }, v === null ? `${label} assigned minutes derived` : `${label} assigned minutes set to ${v}`)}
            help={`Empty = derived as available − support. Engine uses ${formatKpi("minutes", metrics?.assignedMinutes ?? null)} (${metrics?.assignedMinutesSource ?? "—"}).`}
          />
          <NumberField id={`sup-${ws.id}`} label="Workstation support" unit="min/hr" value={ws.supMin} parse={(t) => parseNumberText(t, { label: "Support minutes" })} readOnly={readOnly} onCommit={(v) => perform({ kind: "setWorkstationSupportMinutes", wsId: ws.id, minutes: v as number }, `${label} support minutes set to ${v}`)} help="Minutes mode: when > 0 it replaces the per-operation minutes (F7)." />
        </div>
        {check && (
          <p className={`text-xs ${check.valid ? "text-emerald-700 dark:text-emerald-300" : "font-medium text-rose-700 dark:text-rose-300"}`} role="status">
            Engine: assigned {formatKpi("minutes", metrics?.assignedMinutes ?? null)} + support {formatKpi("minutes", metrics?.supportBudget ?? null)} = {formatKpi("minutes", check.totalMinutes)} of {formatKpi("minutes", metrics?.avMin ?? null)}.{" "}
            {check.valid ? "Minute rule OK." : `Minute rule broken (${check.reasons.map((r) => REASONS[r] ?? r).join("; ")}), excess ${formatKpi("minutes", check.excessMinutes)}.`}
          </p>
        )}
        {minuteNotes.map((w, i) => <p key={i} className={`text-xs ${w.severity === "error" ? "text-rose-700 dark:text-rose-300" : "text-amber-800 dark:text-amber-200"}`}>{w.message}</p>)}
        <span className="flex gap-4">
          <button type="button" className="text-xs text-[#7367f0] underline" onClick={() => board.openDrawer({ kind: "support", wsId: ws.id })}>Supported operations…</button>
          <button type="button" className="text-xs text-[#7367f0] underline" onClick={() => board.openDrawer({ kind: "group", wsId: ws.id })}>Operation groups…</button>
        </span>
      </section>

      <section className="space-y-3">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Manual SMV</h3>
        {ws.assignOps.length + ws.supportOps.length === 0 ? <p className="text-xs text-gray-500">No operations on this workstation.</p> : (["assign", "support"] as SectionKind[]).map(msmvSection)}
      </section>

      <section className="space-y-3" aria-labelledby={`tech-${ws.id}`}>
        <div>
          <h3 id={`tech-${ws.id}`} className="text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Technical details</h3>
          <p className="text-[11px] text-gray-500 dark:text-gray-400">Text kept exactly as typed; not used in any calculation. Clearing a field removes it.</p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {TECH_DETAIL_FIELDS.map((f) => (
            <div key={f.key} className={f.key === "notes" ? "sm:col-span-2" : undefined}>
              <TextField
                id={`tech-${f.key}-${ws.id}`}
                label={f.label}
                value={ws.techDetails?.[f.key] ?? ""}
                readOnly={readOnly}
                multiline={f.key === "notes"}
                {...(f.key === "notes" && !readOnly ? { help: "Ctrl + Enter or leaving the field applies." } : {})}
                onCommit={(v) => perform({ kind: "setTechDetail", wsId: ws.id, key: f.key, text: v }, v === "" ? `${label} ${f.label.toLowerCase()} cleared` : `${label} ${f.label.toLowerCase()} set`)}
              />
            </div>
          ))}
        </div>
      </section>

      <section>
        <h3 className="mb-1 text-xs font-semibold uppercase tracking-wide text-gray-500 dark:text-gray-400">Engine</h3>
        <p className="text-xs">Load {formatKpi("load", metrics?.load ?? null)} · predicted {formatKpi("load", metrics?.predictedLoad ?? null)}</p>
        <ul className="mt-1 space-y-0.5 text-xs">{warnings.filter((w) => !MINUTE_CODES.has(w.code) && !MSMV_CODES.has(w.code)).map((w, i) => <li key={i} className={w.severity === "error" ? "text-rose-700 dark:text-rose-300" : "text-gray-600 dark:text-gray-300"}>{w.message}</li>)}</ul>
      </section>

      {!readOnly && (
        <button type="button" className={`${ui.buttonSecondary} text-rose-700 dark:text-rose-300`} onClick={() => requestRemoval(ws.id)}>
          <Trash2 size={14} aria-hidden /> Remove workstation…
        </button>
      )}
    </Drawer>
  );
}
