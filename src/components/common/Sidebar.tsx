import { Link, useLocation } from "react-router-dom";
import {
  Activity,
  Cpu,
  Database,
  FilePlus2,
  Layers,
  LayoutDashboard,
  Settings2,
  X,
  type LucideIcon,
} from "lucide-react";
import { isNavActive, NAV_ITEMS, ROUTES, type NavIcon } from "../../utils/app/navigation.ts";

const ICONS: Record<NavIcon, LucideIcon> = {
  dashboard: LayoutDashboard,
  newLayout: FilePlus2,
  layouts: Layers,
  data: Database,
  settings: Settings2,
  engine: Cpu,
};

interface SidebarProps {
  /** Icons only (tablet / user-collapsed desktop). */
  collapsed: boolean;
  /** Phone: shown as an overlay drawer. */
  mobile: boolean;
  mobileOpen: boolean;
  onNavigate: () => void;
}

export default function Sidebar({ collapsed, mobile, mobileOpen, onNavigate }: SidebarProps) {
  const { pathname } = useLocation();
  if (mobile && !mobileOpen) return null;
  const narrow = collapsed && !mobile;

  return (
    <>
      {mobile && <div className="fixed inset-0 z-30 bg-black/40" onClick={onNavigate} aria-hidden />}
      <aside
        className={`${mobile ? "fixed inset-y-0 left-0 z-40 w-64 shadow-xl" : `sticky top-0 h-screen shrink-0 ${narrow ? "w-16" : "w-60"}`} flex flex-col border-r border-gray-200 bg-white transition-[width] duration-200 dark:border-gray-800 dark:bg-[#161d2b]`}
        aria-label="Main navigation"
      >
        <div className={`flex h-14 items-center gap-2 border-b border-gray-200 px-4 dark:border-gray-800 ${narrow ? "justify-center px-0" : ""}`}>
          <div className="rounded-md bg-[#7367f0] p-1.5 text-white">
            <Activity size={18} aria-hidden />
          </div>
          {!narrow && (
            <div className="min-w-0 leading-tight">
              <div className="truncate text-sm font-bold text-gray-900 dark:text-gray-100">NIDLE</div>
              <div className="truncate text-[11px] text-gray-500 dark:text-gray-400">Line Balancer</div>
            </div>
          )}
          {mobile && (
            <button type="button" onClick={onNavigate} className="ml-auto rounded p-1 text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800" aria-label="Close menu">
              <X size={18} />
            </button>
          )}
        </div>
        <nav className="flex-1 space-y-1 overflow-y-auto p-2">
          {NAV_ITEMS.map((item) => {
            const Icon = ICONS[item.icon];
            const active = isNavActive(item, pathname);
            return (
              <Link
                key={item.route}
                to={ROUTES[item.route].path}
                onClick={onNavigate}
                title={narrow ? item.label : undefined}
                aria-current={active ? "page" : undefined}
                className={`flex items-center gap-3 rounded-md px-3 py-2 text-sm font-medium transition-colors ${narrow ? "justify-center px-0" : ""} ${
                  active
                    ? "bg-[#7367f0] text-white shadow-sm"
                    : "text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
                }`}
              >
                <Icon size={18} aria-hidden />
                {!narrow && <span className="truncate">{item.label}</span>}
              </Link>
            );
          })}
        </nav>
      </aside>
    </>
  );
}
