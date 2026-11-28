// Shared Tailwind class strings for Phase 4c forms and panels (light + dark).
export const card = "rounded-lg bg-white shadow-sm dark:bg-[#1a2232]";
export const cardHeader = "flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-4 py-3 dark:border-gray-700";
export const label = "mb-1 block text-xs font-semibold text-gray-600 dark:text-gray-300";
export const input =
  "w-full rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm text-gray-900 focus:border-[#7367f0] focus:outline-none focus:ring-2 focus:ring-[#7367f0]/30 dark:border-gray-600 dark:bg-[#111826] dark:text-gray-100";
export const inputError = "border-rose-400 focus:border-rose-500 focus:ring-rose-500/30 dark:border-rose-500";
export const fieldError = "mt-1 text-xs text-rose-700 dark:text-rose-300";
export const buttonPrimary =
  "inline-flex items-center justify-center gap-2 rounded-md bg-[#7367f0] px-3 py-1.5 text-sm font-medium text-white hover:bg-[#665be0] disabled:cursor-not-allowed disabled:opacity-50";
export const buttonSecondary =
  "inline-flex items-center justify-center gap-2 rounded-md border border-gray-300 bg-white px-3 py-1.5 text-sm font-medium text-gray-700 hover:bg-gray-50 disabled:cursor-not-allowed disabled:opacity-50 dark:border-gray-600 dark:bg-[#232c3d] dark:text-gray-200 dark:hover:bg-[#2a3447]";
/** `relative` keeps absolutely positioned children (e.g. sr-only labels) inside the scroll area. */
export const tableWrap = "relative overflow-x-auto";
export const th = "px-3 py-2 text-left text-xs font-semibold text-gray-500 dark:text-gray-400";
export const td = "px-3 py-2 align-top";
export const notice = {
  info: "rounded-md bg-sky-50 p-3 text-sm text-sky-900 dark:bg-sky-500/10 dark:text-sky-200",
  warn: "rounded-md bg-amber-50 p-3 text-sm text-amber-900 dark:bg-amber-500/10 dark:text-amber-200",
  error: "rounded-md bg-rose-50 p-3 text-sm text-rose-900 dark:bg-rose-500/10 dark:text-rose-200",
  ok: "rounded-md bg-emerald-50 p-3 text-sm text-emerald-900 dark:bg-emerald-500/10 dark:text-emerald-200",
};
export const changedBadge =
  "inline-flex items-center rounded border border-violet-300 bg-violet-50 px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide text-violet-800 dark:border-violet-500/40 dark:bg-violet-500/10 dark:text-violet-300";
