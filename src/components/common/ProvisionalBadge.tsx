/** Marks a rule or KPI that is not yet confirmed by the business. */
export default function ProvisionalBadge({ title }: { title?: string }) {
  return (
    <span
      className="inline-flex items-center rounded border border-sky-300 bg-sky-50 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-sky-800 dark:border-sky-500/40 dark:bg-sky-500/10 dark:text-sky-300"
      title={title ?? "Provisional: an assumption awaiting business confirmation. Configurable, not an approved rule."}
    >
      Provisional
    </span>
  );
}
