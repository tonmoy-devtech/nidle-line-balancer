import { Check } from "lucide-react";
import { WIZARD_STEPS, type WizardStep } from "../../../utils/line-balancing/wizard/wizardState.ts";

/** Accessible step indicator; a step is clickable when `canEnter` allows it. */
export default function WizardStepper({ step, canEnter, onSelect }: { step: WizardStep; canEnter: (s: WizardStep) => boolean; onSelect: (s: WizardStep) => void }) {
  return (
    <nav aria-label="Wizard steps" className="mb-6">
      <ol className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        {WIZARD_STEPS.map((title, i) => {
          const s = i as WizardStep;
          const active = s === step;
          const done = s < step;
          const enabled = canEnter(s);
          return (
            <li key={title}>
              <button
                type="button"
                onClick={() => onSelect(s)}
                disabled={!enabled}
                aria-current={active ? "step" : undefined}
                className={`flex w-full items-center gap-2 rounded-md border px-3 py-2 text-left text-sm transition-colors disabled:cursor-not-allowed disabled:opacity-60 ${
                  active
                    ? "border-[#7367f0] bg-[#7367f0]/10 font-semibold text-[#5b50d6] dark:text-[#a39cf7]"
                    : "border-gray-200 bg-white text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-[#1a2232] dark:text-gray-300 dark:hover:bg-[#232c3d]"
                }`}
              >
                <span className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full text-xs font-bold ${active ? "bg-[#7367f0] text-white" : done ? "bg-emerald-500 text-white" : "bg-gray-200 text-gray-600 dark:bg-gray-700 dark:text-gray-300"}`}>
                  {done ? <Check size={14} aria-hidden /> : i + 1}
                </span>
                <span className="truncate">{title}</span>
              </button>
            </li>
          );
        })}
      </ol>
    </nav>
  );
}
