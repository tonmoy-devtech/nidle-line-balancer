import { Loader2 } from "lucide-react";

/** Shown while a lazily loaded page chunk downloads. */
export default function PageLoading() {
  return (
    <div className="flex items-center gap-2 py-16 text-sm text-gray-500 dark:text-gray-400" role="status" aria-live="polite">
      <Loader2 size={16} className="animate-spin" aria-hidden /> Loading…
    </div>
  );
}
