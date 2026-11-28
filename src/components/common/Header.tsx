import { useLocation } from "react-router-dom";
import { Menu, Moon, PanelLeftClose, PanelLeftOpen, Sun } from "lucide-react";
import { titleForPath } from "../../utils/app/navigation.ts";
import type { ThemeMode } from "../../utils/app/themePreference.ts";
import SimulatedBadge from "./SimulatedBadge.tsx";

interface HeaderProps {
  mode: ThemeMode;
  onToggleTheme: () => void;
  mobile: boolean;
  collapsed: boolean;
  onMenu: () => void;
}

export default function Header({ mode, onToggleTheme, mobile, collapsed, onMenu }: HeaderProps) {
  const { pathname } = useLocation();
  const MenuIcon = mobile ? Menu : collapsed ? PanelLeftOpen : PanelLeftClose;
  const menuLabel = mobile ? "Open menu" : collapsed ? "Expand sidebar" : "Collapse sidebar";

  return (
    <header className="sticky top-0 z-20 flex h-14 items-center gap-3 border-b border-gray-200 bg-white/90 px-4 backdrop-blur dark:border-gray-800 dark:bg-[#161d2b]/90">
      <button
        type="button"
        onClick={onMenu}
        className="rounded-md p-1.5 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
        aria-label={menuLabel}
        title={menuLabel}
      >
        <MenuIcon size={20} />
      </button>
      <div className="min-w-0 flex-1 truncate text-sm font-semibold text-gray-800 dark:text-gray-100">{titleForPath(pathname)}</div>
      <SimulatedBadge />
      <button
        type="button"
        onClick={onToggleTheme}
        className="rounded-md p-1.5 text-gray-600 hover:bg-gray-100 dark:text-gray-300 dark:hover:bg-gray-800"
        aria-label={mode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        title={mode === "dark" ? "Switch to light mode" : "Switch to dark mode"}
      >
        {mode === "dark" ? <Sun size={20} /> : <Moon size={20} />}
      </button>
    </header>
  );
}
