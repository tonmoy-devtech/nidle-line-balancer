// Rules & settings: the provisional rules (read-only defaults; each saved
// layout version stores its own copy) and, since Phase 4b, Data & backup.
import { Info } from "lucide-react";
import PageHeader from "../../components/common/PageHeader.tsx";
import DataBackupPanel from "../../components/line-balancing/DataBackupPanel.tsx";
import ProvisionalBadge from "../../components/common/ProvisionalBadge.tsx";
import { describeDefaultRules, FIXED_PROVISIONAL_ASSUMPTIONS } from "../../utils/app/provisionalRuleCatalog.ts";
import { ROUTES } from "../../utils/app/navigation.ts";

export default function RulesSettings() {
  const rows = describeDefaultRules();
  return (
    <>
      <PageHeader title={ROUTES.settings.title} description={ROUTES.settings.description} />

      <div className="mb-4 flex gap-3 rounded-lg border border-sky-200 bg-sky-50 p-4 text-sm text-sky-900 dark:border-sky-500/30 dark:bg-sky-500/10 dark:text-sky-200" role="note">
        <Info size={18} className="mt-0.5 shrink-0" aria-hidden />
        <p>
          These rules are <b>provisional</b>: they are assumptions awaiting business confirmation, not approved rules.
          The values shown are the optimizer's defaults. Every saved layout version keeps its own copy of the rules it was made
          with, so its results can be reproduced later; editing them per layout comes with the layout screens.
        </p>
      </div>

      <section className="mb-6 overflow-hidden rounded-lg bg-white shadow-sm dark:bg-[#1a2232]">
        <h2 className="border-b border-gray-200 px-4 py-3 text-sm font-semibold dark:border-gray-700">Configurable rules (defaults)</h2>
        <div className="overflow-x-auto">
          <table className="w-full min-w-[640px] text-sm">
            <thead>
              <tr className="text-left text-gray-500 dark:text-gray-400">
                <th className="px-4 py-2 font-semibold">Rule</th>
                <th className="px-4 py-2 font-semibold">Default</th>
                <th className="px-4 py-2 font-semibold">Meaning</th>
                <th className="px-4 py-2 font-semibold">Source</th>
              </tr>
            </thead>
            <tbody>
              {rows.map(({ rule, value }) => (
                <tr key={rule.key} className="border-t border-gray-100 align-top dark:border-gray-800">
                  <td className="px-4 py-3">
                    <div className="font-medium text-gray-900 dark:text-gray-100">{rule.name}</div>
                    <div className="mt-1"><ProvisionalBadge /></div>
                  </td>
                  <td className="px-4 py-3 font-mono whitespace-nowrap">{value}</td>
                  <td className="px-4 py-3 text-gray-600 dark:text-gray-300">{rule.meaning}</td>
                  <td className="px-4 py-3 whitespace-nowrap text-gray-500 dark:text-gray-400">{rule.source}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="overflow-hidden rounded-lg bg-white shadow-sm dark:bg-[#1a2232]">
        <h2 className="border-b border-gray-200 px-4 py-3 text-sm font-semibold dark:border-gray-700">Built-in provisional assumptions</h2>
        <ul className="divide-y divide-gray-100 dark:divide-gray-800">
          {FIXED_PROVISIONAL_ASSUMPTIONS.map((a) => (
            <li key={a.name} className="flex flex-wrap items-start gap-x-4 gap-y-1 px-4 py-3 text-sm">
              <div className="min-w-[14rem] font-medium text-gray-900 dark:text-gray-100">
                {a.name} <ProvisionalBadge />
              </div>
              <div className="flex-1 text-gray-600 dark:text-gray-300">{a.meaning}</div>
              <div className="whitespace-nowrap text-gray-500 dark:text-gray-400">{a.source}</div>
            </li>
          ))}
        </ul>
      </section>

      <DataBackupPanel />
    </>
  );
}
