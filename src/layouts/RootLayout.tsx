// App shell: Sidebar + Header + routed page (nidleweb-react RootLayout pattern).
// Desktop (> 1024 px): full sidebar, user-collapsible. Tablet (768–1024 px):
// icon-only sidebar. Phone (< 768 px): sidebar opens as an overlay menu.
import { Suspense, useEffect, useState } from "react";
import { Outlet, useLocation } from "react-router-dom";
import Header from "../components/common/Header.tsx";
import Sidebar from "../components/common/Sidebar.tsx";
import { useMode } from "../hooks/useMode.ts";
import PageLoading from "../components/common/PageLoading.tsx";

const TABLET_MAX = 1024;
const PHONE_MAX = 767;

function viewportWidth(): number {
  return typeof window === "undefined" ? TABLET_MAX + 1 : window.innerWidth;
}

export default function RootLayout() {
  const { mode, toggle } = useMode();
  const [width, setWidth] = useState(viewportWidth);
  const [userCollapsed, setUserCollapsed] = useState(false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const { pathname } = useLocation();

  useEffect(() => {
    const onResize = () => setWidth(viewportWidth());
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, []);

  // Close the phone menu after navigation.
  useEffect(() => setMobileOpen(false), [pathname]);

  const mobile = width <= PHONE_MAX;
  const collapsed = !mobile && (width <= TABLET_MAX || userCollapsed);

  return (
    <div className="flex min-h-screen bg-gray-100 text-gray-800 dark:bg-[#111826] dark:text-gray-100">
      <Sidebar collapsed={collapsed} mobile={mobile} mobileOpen={mobileOpen} onNavigate={() => setMobileOpen(false)} />
      <div className="flex min-w-0 flex-1 flex-col">
        <Header
          mode={mode}
          onToggleTheme={toggle}
          mobile={mobile}
          collapsed={collapsed}
          onMenu={() => (mobile ? setMobileOpen(true) : setUserCollapsed((c) => !c))}
        />
        <main className="min-w-0 flex-1 px-4 py-6 md:px-6">
          <Suspense fallback={<PageLoading />}>
            <Outlet />
          </Suspense>
        </main>
      </div>
    </div>
  );
}
