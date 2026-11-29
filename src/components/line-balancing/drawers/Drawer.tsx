import { useEffect, useRef, type ReactNode } from "react";
import { X } from "lucide-react";
import { useScrollLock } from "../../../hooks/useScrollLock.ts";

/**
 * Accessible right-side drawer (phase-4d-3-plan E5): focus moves in, Tab stays
 * inside, Escape closes, focus returns to the opener. Full width on phones.
 */
export default function Drawer({ title, subtitle, onClose, children, initialFocusId }: { title: string; subtitle?: string; onClose: () => void; children: ReactNode; initialFocusId?: string }) {
  const panel = useRef<HTMLDivElement>(null);
  useScrollLock();
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    // The requested field, else the first form field in the body, else the close button.
    const first =
      (initialFocusId && document.getElementById(initialFocusId)) ||
      panel.current?.querySelector<HTMLElement>("[data-drawer-body] input, [data-drawer-body] select, [data-drawer-body] button") ||
      panel.current?.querySelector<HTMLElement>("button");
    setTimeout(() => first?.focus(), 0);
    return () => {
      setTimeout(() => opener?.isConnected && opener.focus(), 0);
    };
  }, [initialFocusId]);
  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key !== "Tab") return;
    const items = [...(panel.current?.querySelectorAll<HTMLElement>('input, select, textarea, button, [href], [tabindex]:not([tabindex="-1"])') ?? [])].filter((el) => !el.hasAttribute("disabled"));
    if (items.length === 0) return;
    const first = items[0] as HTMLElement;
    const last = items[items.length - 1] as HTMLElement;
    if (e.shiftKey && document.activeElement === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && document.activeElement === last) {
      e.preventDefault();
      first.focus();
    }
  };
  return (
    <div className="fixed inset-0 z-40 flex justify-end" onKeyDown={onKeyDown}>
      <div className="absolute inset-0 bg-black/30" onClick={onClose} aria-hidden />
      <div ref={panel} role="dialog" aria-modal="true" aria-label={title} className="relative flex h-full w-full flex-col bg-white shadow-2xl sm:max-w-md dark:bg-[#1a2232]">
        <header className="flex items-start justify-between gap-2 border-b border-gray-200 px-4 py-3 dark:border-gray-700">
          <div className="min-w-0">
            <h2 className="text-base font-semibold">{title}</h2>
            {subtitle && <p className="text-xs text-gray-500 dark:text-gray-400">{subtitle}</p>}
          </div>
          <button type="button" onClick={onClose} className="rounded p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Close">
            <X size={18} />
          </button>
        </header>
        <div data-drawer-body className="flex-1 space-y-5 overflow-y-auto px-4 py-4 text-sm">{children}</div>
      </div>
    </div>
  );
}
