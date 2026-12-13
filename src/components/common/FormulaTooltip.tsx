/** Where the bubble opens, relative to its `group relative` trigger. */
export const TOOLTIP_BELOW = "left-1/2 top-full mt-1 -translate-x-1/2";
/** Left-aligned with the trigger, below / above it (e.g. a table's first column). */
export const TOOLTIP_BELOW_START = "left-0 top-full mt-1";
export const TOOLTIP_ABOVE_START = "left-0 bottom-full mb-1";

/**
 * The KPI formula tooltip bubble (board KPI strip, AI Suggest Compare table).
 * Render it inside a focusable `group relative` element that points at `id`
 * with aria-describedby: it shows on hover and on keyboard focus.
 * An array's first line is the formula (bold); the rest explain it.
 */
export default function FormulaTooltip({ id, formula, extra, position = TOOLTIP_BELOW, className = "" }: {
  id: string;
  formula: string | readonly string[];
  /** Amber note under the formula (engine warning / reason). */
  extra?: string | null;
  position?: string;
  className?: string;
}) {
  const lines = typeof formula === "string" ? [formula] : formula;
  return (
    <span
      id={id}
      role="tooltip"
      className={`pointer-events-none invisible absolute ${position} z-20 block w-56 rounded-md border border-gray-200 bg-white px-2.5 py-1.5 text-left text-[11px] font-normal leading-snug text-gray-700 opacity-0 shadow-lg dark:border-gray-600 dark:text-gray-100 transition-opacity group-hover:visible group-hover:opacity-100 group-focus-visible:visible group-focus-visible:opacity-100 dark:bg-gray-800 ${className}`}
    >
      {lines.map((line, i) => (
        <span key={i} className={`block ${i === 0 && typeof formula !== "string" ? "font-semibold" : ""}`}>{line}</span>
      ))}
      {extra && <span className="mt-1 block text-amber-700 dark:text-amber-300">{extra}</span>}
    </span>
  );
}
