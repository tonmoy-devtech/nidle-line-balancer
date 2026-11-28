import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";

interface EmptyStateProps {
  icon: LucideIcon;
  title: string;
  message: ReactNode;
  children?: ReactNode;
}

/** Centered placeholder used for empty lists and not-yet-built screens. */
export default function EmptyState({ icon: Icon, title, message, children }: EmptyStateProps) {
  return (
    <section className="flex flex-col items-center rounded-lg border border-dashed border-gray-300 bg-white px-6 py-12 text-center dark:border-gray-700 dark:bg-[#1a2232]">
      <div className="mb-4 rounded-full bg-[#7367f0]/10 p-3 text-[#7367f0]">
        <Icon size={28} aria-hidden />
      </div>
      <h2 className="text-base font-semibold text-gray-900 dark:text-gray-100">{title}</h2>
      <div className="mt-2 max-w-md text-sm text-gray-500 dark:text-gray-400">{message}</div>
      {children && <div className="mt-5">{children}</div>}
    </section>
  );
}
