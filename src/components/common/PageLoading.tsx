import Spinner from "./Spinner.tsx";

/**
 * Centered page / section loader, used while a page chunk downloads or its data
 * loads. It fades in after a short delay so quick loads do not flash it.
 */
export default function PageLoading({ label = "Loading…", hint }: { label?: string; hint?: string }) {
  return (
    <div className="loader-delayed flex min-h-[40vh] flex-col items-center justify-center gap-3 py-16 text-center" role="status" aria-live="polite">
      <div className="flex h-16 w-16 items-center justify-center rounded-full bg-white shadow-sm ring-1 ring-gray-200 dark:bg-[#1a2232] dark:ring-gray-700">
        <Spinner size="md" className="text-[#7367f0]" />
      </div>
      <p className="text-sm font-medium text-gray-700 dark:text-gray-200">{label}</p>
      {hint && <p className="max-w-xs text-xs text-gray-500 dark:text-gray-400">{hint}</p>}
    </div>
  );
}
