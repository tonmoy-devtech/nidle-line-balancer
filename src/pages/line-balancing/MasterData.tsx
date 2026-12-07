// Master data (read-only): the simulated styles with their operation
// breakdowns, operators with attendance, training and machine skills, machine
// types and each line's machine inventory. Same data the wizard loads
// (loadMasterData); nothing here can change it. Style SMV is the engine's F1.
import { useEffect, useMemo, useState } from "react";
import { Search } from "lucide-react";
import * as ui from "../../components/common/uiClasses.ts";
import PageHeader from "../../components/common/PageHeader.tsx";
import PageLoading from "../../components/common/PageLoading.tsx";
import { loadMasterData, lineInventory, type MasterData as MasterDataModel } from "../../services/line-balancing/masterData.service.ts";
import { ROUTES } from "../../utils/app/navigation.ts";
import { formatKpi, formatNumber } from "../../utils/line-balancing/kpiFormat.ts";

type Tab = "styles" | "operators" | "machines";
const TABS: [Tab, string][] = [["styles", "Styles & operations"], ["operators", "Operators"], ["machines", "Machines & lines"]];

function StylesTab({ m }: { m: MasterDataModel }) {
  const [styleId, setStyleId] = useState(m.styles[0]?.id ?? "");
  const style = m.dataset.styles.find((s) => s.id === styleId);
  return (
    <div className="space-y-4">
      <section className={ui.card} aria-label="Styles">
        <div className={ui.tableWrap}>
          <table className="w-full text-sm">
            <thead><tr>{["Style", "Buyer", "Item", "Operations", "Style SMV", ""].map((h) => <th key={h || "action"} scope="col" className={ui.th}>{h}</th>)}</tr></thead>
            <tbody>
              {m.styles.map((s) => (
                <tr key={s.id} className={`border-t border-gray-100 dark:border-gray-800 ${s.id === styleId ? "bg-[#7367f0]/5" : ""}`}>
                  <th scope="row" className={`${ui.td} text-left font-mono`}>{s.styleNo}</th>
                  <td className={ui.td}>{s.buyer}</td>
                  <td className={ui.td}>{s.item}</td>
                  <td className={`${ui.td} font-mono`}>{s.operationCount}</td>
                  <td className={`${ui.td} font-mono`}>{formatKpi("styleSmv", s.styleSmv)}</td>
                  <td className={ui.td}>
                    <button type="button" className={`${ui.buttonSecondary} px-2 py-1 text-xs`} aria-pressed={s.id === styleId} onClick={() => setStyleId(s.id)}>
                      {s.id === styleId ? "Shown below" : "Show operations"}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      {style && (
        <section className={ui.card} aria-labelledby="ob-heading">
          <h2 id="ob-heading" className="border-b border-gray-200 px-4 py-3 text-sm font-semibold dark:border-gray-700">Operation breakdown: {style.item} ({style.styleNo})</h2>
          <div className={ui.tableWrap}>
            <table className="w-full text-sm">
              <thead><tr>{["Seq", "Operation", "M/C", "SMV", "Depends on", "Training", "Part"].map((h) => <th key={h} scope="col" className={ui.th}>{h}</th>)}</tr></thead>
              <tbody>
                {style.ob.map((o) => (
                  <tr key={o.seq} className="border-t border-gray-100 dark:border-gray-800">
                    <td className={`${ui.td} font-mono`}>{o.seq}</td>
                    <th scope="row" className={`${ui.td} text-left font-normal`}>{o.operation}</th>
                    <td className={`${ui.td} font-mono text-xs`}>{o.mcType}</td>
                    <td className={`${ui.td} font-mono`}>{formatNumber(o.smv, 3)}</td>
                    <td className={`${ui.td} font-mono text-xs`}>{o.dep || "—"}</td>
                    <td className={`${ui.td} text-xs`}>{o.isTrainingRequired ? "Required" : "—"}</td>
                    <td className={`${ui.td} text-xs`}>{o.part?.partName ?? "—"}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}
    </div>
  );
}

function OperatorsTab({ m }: { m: MasterDataModel }) {
  const [query, setQuery] = useState("");
  const [presentOnly, setPresentOnly] = useState(false);
  const skills = useMemo(() => {
    const map = new Map<string, { mcType: string; performance: number }[]>();
    for (const s of m.dataset.machineSkills) map.set(s.operatorId, [...(map.get(s.operatorId) ?? []), s]);
    return map;
  }, [m]);
  const q = query.trim().toLowerCase();
  const rows = m.dataset.operators.filter((o) => (!presentOnly || o.present) && (!q || `${o.id} ${o.name}`.toLowerCase().includes(q)));
  const present = m.dataset.operators.filter((o) => o.present).length;
  return (
    <section className={ui.card} aria-label="Operators">
      <div className="flex flex-wrap items-end gap-3 border-b border-gray-200 p-3 dark:border-gray-700">
        <div className="w-full sm:w-64">
          <label htmlFor="md-op-q" className={ui.label}>Find operator</label>
          <div className="relative">
            <Search size={14} className="pointer-events-none absolute left-2.5 top-2.5 text-gray-400" aria-hidden />
            <input id="md-op-q" className={`${ui.input} pl-8`} value={query} placeholder="Name or id" onChange={(e) => setQuery(e.target.value)} />
          </div>
        </div>
        <label className="flex items-center gap-2 pb-2 text-sm"><input type="checkbox" checked={presentOnly} onChange={(e) => setPresentOnly(e.target.checked)} /> Present only</label>
        <p className="pb-2 text-xs text-gray-500 dark:text-gray-400" role="status">{rows.length} shown · {present} of {m.dataset.operators.length} present today</p>
      </div>
      <div className={ui.tableWrap}>
        <table className="w-full text-sm">
          <thead><tr>{["Operator", "Attendance", "Machine skills (performance)", "Trained operations"].map((h) => <th key={h} scope="col" className={ui.th}>{h}</th>)}</tr></thead>
          <tbody>
            {rows.map((o) => (
              <tr key={o.id} className="border-t border-gray-100 dark:border-gray-800">
                <th scope="row" className={`${ui.td} whitespace-nowrap text-left font-medium`}>{o.name}<span className="block font-mono text-[11px] font-normal text-gray-500">{o.id}</span></th>
                <td className={`${ui.td} text-xs`}>{o.present ? "Present" : <span className="text-gray-500">Absent</span>}</td>
                <td className={`${ui.td} font-mono text-xs`}>{(skills.get(o.id) ?? []).map((s) => `${s.mcType} ${formatNumber(s.performance, 2)}`).join(" · ") || "—"}</td>
                <td className={`${ui.td} text-xs`}>{o.trainedOperations.join(", ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {rows.length === 0 && <p className="p-4 text-sm text-gray-500">No operator matches.</p>}
    </section>
  );
}

function MachinesTab({ m }: { m: MasterDataModel }) {
  const types = m.dataset.machineTypes;
  const inventory = useMemo(() => new Map(m.lines.map((l) => [l.id, lineInventory(m.dataset, l.id)])), [m]);
  return (
    <div className="space-y-4">
      <section className={ui.card} aria-labelledby="mt-heading">
        <h2 id="mt-heading" className="border-b border-gray-200 px-4 py-3 text-sm font-semibold dark:border-gray-700">Machine types ({types.length})</h2>
        <div className={ui.tableWrap}>
          <table className="w-full text-sm">
            <thead><tr>{["Code", "Name", "Kind"].map((h) => <th key={h} scope="col" className={ui.th}>{h}</th>)}</tr></thead>
            <tbody>
              {types.map((t) => (
                <tr key={t.code} className="border-t border-gray-100 dark:border-gray-800">
                  <th scope="row" className={`${ui.td} text-left font-mono`}>{t.code}</th>
                  <td className={ui.td}>{t.name}</td>
                  <td className={`${ui.td} text-xs`}>{t.isHelper ? "Helper / manual (may join any workstation)" : "Machine"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className={ui.card} aria-labelledby="inv-heading">
        <h2 id="inv-heading" className="border-b border-gray-200 px-4 py-3 text-sm font-semibold dark:border-gray-700">Lines and machine inventory ({m.lines.length} lines)</h2>
        <div className={ui.tableWrap}>
          <table className="w-full text-sm">
            <thead>
              <tr>
                <th scope="col" className={ui.th}>Line</th>
                {types.filter((t) => !t.isHelper).map((t) => <th key={t.code} scope="col" className={`${ui.th} font-mono`}>{t.code}</th>)}
              </tr>
            </thead>
            <tbody>
              {m.lines.map((l) => (
                <tr key={l.id} className="border-t border-gray-100 dark:border-gray-800">
                    <th scope="row" className={`${ui.td} whitespace-nowrap text-left font-medium`}>{l.name}<span className="block text-[11px] font-normal text-gray-500">{l.unit} · {l.id}</span></th>
                    {types.filter((t) => !t.isHelper).map((t) => <td key={t.code} className={`${ui.td} text-center font-mono`}>{inventory.get(l.id)?.[t.code] ?? "—"}</td>)}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}

export default function MasterData() {
  const [m, setM] = useState<MasterDataModel | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>("styles");
  useEffect(() => {
    let alive = true;
    loadMasterData()
      .then((d) => alive && setM(d))
      .catch((e: unknown) => alive && setError(e instanceof Error ? e.message : String(e)));
    return () => {
      alive = false;
    };
  }, []);

  const header = <PageHeader title={ROUTES.data.title} description="Read-only. Simulated example data (not NIDLE production data); layouts store their own copy when created." />;
  if (error) return <>{header}<p className={ui.notice.error} role="alert">Master data could not be loaded: {error}</p></>;
  if (!m) return <>{header}<PageLoading label="Loading master data…" /></>;
  return (
    <>
      {header}
      <div className="space-y-4">
        <div role="tablist" aria-label="Master data" className="inline-flex max-w-full flex-wrap rounded-md border border-gray-200 p-0.5 dark:border-gray-700">
          {TABS.map(([t, label]) => (
            <button key={t} type="button" role="tab" id={`md-tab-${t}`} aria-selected={tab === t} aria-controls="md-panel" onClick={() => setTab(t)}
              className={`rounded px-3 py-1 text-sm ${tab === t ? "bg-[#7367f0] text-white" : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"}`}>
              {label}
            </button>
          ))}
        </div>
        <div id="md-panel" role="tabpanel" aria-labelledby={`md-tab-${tab}`}>
          {tab === "styles" && <StylesTab m={m} />}
          {tab === "operators" && <OperatorsTab m={m} />}
          {tab === "machines" && <MachinesTab m={m} />}
        </div>
      </div>
    </>
  );
}
