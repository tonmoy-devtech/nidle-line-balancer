import { useId } from "react";
import { AlertTriangle, CheckCircle2, XCircle } from "lucide-react";
import { useLayoutEditor } from "../../../contexts/LayoutEditorContext.tsx";
import { formatKpi, formatNumber, type KpiKey } from "../../../utils/line-balancing/kpiFormat.ts";
import { issueGroups, outputNullReason, predictedBottleneckSeqs } from "../../../utils/line-balancing/board/boardSelectors.ts";
import { manpowerRange, manpowerStatus } from "../../../utils/line-balancing/manpowerPolicy.ts";

const WARN_TEXT = "text-amber-700 dark:text-amber-300";

interface Tile {
  key: string;
  label: string;
  value: string;
  /** Small second line under the value (e.g. "of 20 planned"). */
  sub?: string;
  /** Short formula / meaning, shown as a tooltip (several lines allowed). */
  formula: string | string[];
  /** Engine warning about this KPI (shown in amber with an icon). */
  warn?: string | null;
  /** Why the value is "—" (engine reason). */
  nullReason?: string | null;
}

/** One KPI with a hover / focus tooltip holding its formula. */
function KpiTile({ tile, index }: { tile: Tile; index: number }) {
  const tipId = useId();
  // Open the tip towards the inside of the card: 4 columns from sm, 2 on phones.
  const col4 = index % 4;
  const wide = col4 === 0 ? "sm:left-0 sm:translate-x-0" : col4 === 3 ? "sm:left-auto sm:right-0 sm:translate-x-0" : "";
  const narrow = index % 2 === 0 ? "max-sm:left-0 max-sm:translate-x-0" : "max-sm:left-auto max-sm:right-0 max-sm:translate-x-0";
  const side = `${wide} ${narrow}`;
  const extra = [tile.warn, tile.nullReason].filter(Boolean).join(" ");
  return (
    <div className="group relative min-w-0 rounded outline-none focus-visible:ring-2 focus-visible:ring-[#7367f0]" tabIndex={0} aria-describedby={tipId}>
      <dt className="truncate text-[11px] text-gray-500 underline decoration-dotted underline-offset-2 dark:text-gray-400">{tile.label}</dt>
      <dd className={`font-semibold ${tile.warn ? WARN_TEXT : ""}`}>
        {tile.value}
        {tile.warn && <AlertTriangle size={12} className="ml-1 inline" aria-hidden />}
        {tile.sub && <span className="block text-[11px] font-normal text-gray-500 dark:text-gray-400">{tile.sub}</span>}
        <span
          id={tipId}
          role="tooltip"
          className={`pointer-events-none invisible absolute left-1/2 top-full z-20 mt-1 block w-56 -translate-x-1/2 rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-[11px] font-normal leading-snug text-gray-700 opacity-0 shadow-lg dark:border-gray-600 dark:text-gray-100 transition-opacity group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 dark:bg-gray-800 ${side}`}
        >
          {(Array.isArray(tile.formula) ? tile.formula : [tile.formula]).map((line, i) => (
            <span key={i} className={`block ${i === 0 && Array.isArray(tile.formula) ? "font-semibold" : ""}`}>{line}</span>
          ))}
          {extra && <span className="mt-1 block text-amber-700 dark:text-amber-300">{extra}</span>}
        </span>
      </dd>
    </div>
  );
}

/** The 8 headline line KPIs, exactly as the engine computed them; "—" carries the engine's reason. */
export default function KpiStrip() {
  const { doc, evaluation } = useLayoutEditor();
  const k = evaluation.metrics.kpis;
  const nullReason = outputNullReason(evaluation);
  const issues = issueGroups(evaluation);
  const target = doc.layout.settings.targetOutputPerHour;
  const overPlanned = evaluation.metrics.warnings.some((w) => w.code === "LAYOUT_MP_EXCEEDS_PLANNED");
  const over100 = (v: number | null) => (v !== null && v > 100 ? "Above 100 %: check the performance data, SMVs and available minutes." : null);
  const reasonIfNull = (v: number | null) => (v === null ? nullReason : null);
  const fmt = (key: KpiKey, v: number | null) => formatKpi(key, v);
  /** Times per piece on this strip: 2 decimals (display only). */
  const minPc = (v: number | null) => (v === null ? "—" : `${formatNumber(v, 2)} min/pc`);
  const positionsDiffer = Math.abs(k.layoutMP - k.layoutPeople) > 1e-9;
  // Manpower policy: the same range the engine checks (doc.rules); a layout stored before the rule has none.
  const policyUnset = doc.rules.manpowerTolerance === undefined;
  const allowed = manpowerRange(k.plannedMP, doc.rules.manpowerTolerance);
  const policy = allowed && k.layoutPeople > 0 ? manpowerStatus(k.layoutPeople, allowed) : null;
  const allowedText = allowed ? (allowed.min === allowed.max ? `${allowed.min}` : `${allowed.min}–${allowed.max}`) : null;
  const predictedSeqs = predictedBottleneckSeqs(evaluation);

  const tiles: Tile[] = [
    {
      key: "manpower",
      label: "Manpower",
      value: `${k.layoutPeople} ${k.layoutPeople === 1 ? "person" : "persons"}`,
      sub: `of ${k.plannedMP ?? "—"} planned${allowedText ? ` · allowed ${allowedText}` : policyUnset ? " · no manpower policy (older layout)" : ""}${positionsDiffer ? ` · ${formatNumber(k.layoutMP, 2)} positions` : ""}`,
      formula: [
        "People on the line: each active workstation = 1 person, a merged group = 1. Compared with Planned MP.",
        allowed
          ? `Manpower policy: ${allowedText} people allowed (Planned MP ${allowed.plannedMP} ± ${+(allowed.tolerance * 100).toFixed(2)} %). Outside it is an error and blocks approval.`
          : policyUnset ? "This layout was saved before the manpower policy, so its headcount is not checked against it." : "Set a valid Planned MP to see the allowed range.",
      ],
      warn: policy === "below" ? `Below the manpower policy minimum (${allowed?.min}): approval is blocked.`
        : policy === "above" ? `Above the manpower policy maximum (${allowed?.max}): approval is blocked.`
        : overPlanned ? (policy === "within" ? "Higher than Planned MP, within the manpower policy." : "Higher than Planned MP.") : null,
    },
    {
      key: "predictedOutput",
      label: "Predicted output",
      value: fmt("predictedOutput", k.predictedOutput),
      formula: "60 ÷ predicted bottleneck × (1 − NPT %). Uses each operator's real performance.",
      nullReason: reasonIfNull(k.predictedOutput),
    },
    {
      key: "targetOutput",
      label: "Target output",
      value: target === null ? "Not set" : fmt("targetOutput", target),
      formula: "The goal you set in Settings (pcs/hr).",
    },
    {
      key: "standardBottleneck",
      label: "Standard bottleneck",
      value: minPc(k.bottleneckWorkload),
      sub: k.bottleneckSeqs.length > 0 ? `op ${k.bottleneckSeqs.join(", ")}` : undefined,
      formula: ["Slowest operation at standard pace (min/pc)", "Standard-pace output = 60 ÷ this."],
      nullReason: reasonIfNull(k.bottleneckWorkload),
    },
    {
      key: "balance",
      label: "Balance efficiency",
      value: fmt("balanceEfficiencyPct", k.balanceEfficiencyPct),
      formula: ["Standard-pace ÷ Potential × 100", "How evenly work is shared across the line."],
      warn: over100(k.balanceEfficiencyPct),
      nullReason: reasonIfNull(k.balanceEfficiencyPct),
    },
    {
      key: "lineEff",
      label: "Line efficiency (predicted)",
      value: fmt("predictedLineEfficiencyPct", k.predictedLineEfficiencyPct),
      formula: ["Predicted output × SMV ÷ (Layout MP × 60) × 100", "How productively the people on the line use their time."],
      warn: over100(k.predictedLineEfficiencyPct),
      nullReason: reasonIfNull(k.predictedLineEfficiencyPct),
    },
    {
      key: "takt",
      label: "Takt time",
      value: minPc(k.taktTime),
      formula: "60 ÷ target output. Time per piece needed to meet the target.",
    },
    {
      key: "predictedBottleneck",
      label: "Predicted bottleneck",
      value: minPc(k.predictedBottleneckWorkload),
      sub: predictedSeqs.length > 0 ? `op ${predictedSeqs.join(", ")}` : undefined,
      formula: "Slowest operation with the operators' real performance (min/pc).",
      nullReason: reasonIfNull(k.predictedBottleneckWorkload),
    },
  ];

  return (
    <section className="rounded-lg bg-white p-3 shadow-sm dark:bg-[#1a2232]" aria-label="Line KPIs">
      <div className="mb-2 flex flex-wrap items-center gap-2 text-xs">
        <span className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 font-semibold ${evaluation.feasible ? "bg-emerald-100 text-emerald-800 dark:bg-emerald-500/15 dark:text-emerald-300" : "bg-rose-100 text-rose-800 dark:bg-rose-500/15 dark:text-rose-300"}`}>
          {evaluation.feasible ? <CheckCircle2 size={12} aria-hidden /> : <XCircle size={12} aria-hidden />} {evaluation.feasible ? "Feasible" : "Not feasible"}
        </span>
        <a href="#constraint-panel" className="rounded-full bg-gray-100 px-2 py-0.5 hover:underline dark:bg-gray-800">{issues.minuteViolations.length} minute violation{issues.minuteViolations.length === 1 ? "" : "s"}</a>
        <a href="#constraint-panel" className="rounded-full bg-gray-100 px-2 py-0.5 hover:underline dark:bg-gray-800">{issues.errorCount} error{issues.errorCount === 1 ? "" : "s"}</a>
        <a href="#constraint-panel" className="rounded-full bg-gray-100 px-2 py-0.5 hover:underline dark:bg-gray-800">{issues.warnings.length} warning{issues.warnings.length === 1 ? "" : "s"}</a>
        <span className="text-gray-500 dark:text-gray-400">{k.assignedOperationCount} assigned · {k.unassignedOperationCount} unassigned · {k.invalidAllocationCount} invalid allocation</span>
      </div>
      <dl className="grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
        {tiles.map((t, i) => <KpiTile key={t.key} tile={t} index={i} />)}
      </dl>
      {nullReason && <p className="mt-2 text-xs text-rose-700 dark:text-rose-300">Output KPIs: {nullReason}</p>}
    </section>
  );
}
