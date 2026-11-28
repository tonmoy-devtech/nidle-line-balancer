import { FlaskConical } from "lucide-react";
import { LINE_BALANCING_DATASET } from "../../static-data/line-balancing/index.ts";

/** Persistent marker: the data is simulated, never NIDLE production data. */
export default function SimulatedBadge() {
  if (!LINE_BALANCING_DATASET.isSimulated) return null;
  return (
    <span
      className="inline-flex items-center gap-1.5 rounded-full border border-amber-300 bg-amber-50 px-2.5 py-1 text-xs font-semibold text-amber-800 dark:border-amber-500/40 dark:bg-amber-500/10 dark:text-amber-300"
      title="All styles, operators, machines and IoT history in this app are simulated. They are not NIDLE production data."
      role="status"
    >
      <FlaskConical size={14} aria-hidden />
      Simulated data
    </span>
  );
}
