import { useMemo } from "react";
import { Tag } from "primereact/tag";
import { Activity, CheckCircle2, Cpu, XCircle } from "lucide-react";
import { computeLayoutMetrics } from "../utils/line-balancing/index.ts";
import {
  ENGINE_SMOKE_EXPECTED,
  ENGINE_SMOKE_SAMPLE,
} from "../static-data/line-balancing/engineSmokeSample.ts";

const LABELS: Record<keyof typeof ENGINE_SMOKE_EXPECTED, { label: string; unit: string }> = {
  styleSmv: { label: "Style SMV", unit: "min/pc" },
  pitchTime: { label: "Pitch time (CL)", unit: "min/pc" },
  bottleneckWorkload: { label: "Bottleneck workload", unit: "min/pc" },
  potentialOutput: { label: "Potential output", unit: "pcs/hr" },
  actualOutput: { label: "Actual output (standard pace)", unit: "pcs/hr" },
  balanceEfficiencyPct: { label: "Balance efficiency", unit: "%" },
  plannedLineEfficiencyPct: { label: "Line efficiency (planned)", unit: "%" },
};

const TOLERANCE = 1e-9;

/**
 * Development status page — proves React + Vite + Tailwind + PrimeReact +
 * Lucide + the calculation engine work together in the browser. The real
 * line-balancing UI is built in the UI phase.
 */
export default function EngineStatus() {
  const rows = useMemo(() => {
    const { kpis } = computeLayoutMetrics(ENGINE_SMOKE_SAMPLE);
    return (Object.keys(ENGINE_SMOKE_EXPECTED) as (keyof typeof ENGINE_SMOKE_EXPECTED)[]).map((key) => {
      const actual = kpis[key];
      const expected = ENGINE_SMOKE_EXPECTED[key];
      const pass = typeof actual === "number" && Math.abs(actual - expected) <= TOLERANCE * Math.max(1, expected);
      return { key, ...LABELS[key], expected, actual, pass };
    });
  }, []);
  const allPass = rows.every((r) => r.pass);

  return (
    <main className="min-h-screen bg-gray-100 dark:bg-[#111826] text-gray-800 dark:text-gray-100 px-4 py-8">
      <div className="mx-auto max-w-3xl">
        <header className="mb-6 flex items-center gap-3">
          <div className="rounded-lg bg-[#7367f0] p-2 text-white">
            <Activity size={22} aria-hidden />
          </div>
          <div>
            <h1 className="text-xl font-bold">NIDLE Line Balancer</h1>
            <p className="text-sm text-gray-500 dark:text-gray-400">Development build · calculation engine status</p>
          </div>
        </header>

        <section className="rounded-lg bg-white dark:bg-[#1a2232] shadow-sm p-5">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
            <h2 className="flex items-center gap-2 font-semibold">
              <Cpu size={18} aria-hidden /> Engine smoke check (5-operation worked example)
            </h2>
            <Tag
              value={allPass ? "All values match the specification" : "Mismatch found"}
              severity={allPass ? "success" : "danger"}
            />
          </div>

          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-gray-500 dark:text-gray-400 border-b border-gray-200 dark:border-gray-700">
                  <th className="py-2 pr-3 font-semibold">Metric</th>
                  <th className="py-2 pr-3 font-semibold text-right">Expected</th>
                  <th className="py-2 pr-3 font-semibold text-right">Engine</th>
                  <th className="py-2 font-semibold">Unit</th>
                  <th className="py-2" />
                </tr>
              </thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.key} className="border-b border-gray-100 dark:border-gray-800 last:border-0">
                    <td className="py-2 pr-3">{r.label}</td>
                    <td className="py-2 pr-3 text-right font-mono">{r.expected.toFixed(2)}</td>
                    <td className="py-2 pr-3 text-right font-mono">{r.actual === null ? "—" : r.actual.toFixed(2)}</td>
                    <td className="py-2 text-gray-500 dark:text-gray-400">{r.unit}</td>
                    <td className="py-2 pl-2">
                      {r.pass
                        ? <CheckCircle2 size={16} className="text-emerald-500" aria-label="match" />
                        : <XCircle size={16} className="text-rose-500" aria-label="mismatch" />}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <p className="mt-4 text-xs text-gray-500 dark:text-gray-400">
            Simulated example data. Values are rounded to 2 decimals for display only; the engine never rounds.
            The line-balancing screens are built in the UI phase.
          </p>
        </section>
      </div>
    </main>
  );
}
