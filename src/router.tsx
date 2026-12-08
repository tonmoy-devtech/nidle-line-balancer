// All routes, nested under RootLayout (nidleweb-react pattern). Paths come from
// utils/app/navigation.ts so the sidebar, titles and routes never disagree.
// Pages are lazy-loaded (Phase 4c, D4); RootLayout holds the Suspense boundary.
import { lazy } from "react";
import { createBrowserRouter, Navigate } from "react-router-dom";
import RootLayout from "./layouts/RootLayout.tsx";
import NotFound from "./pages/NotFound.tsx";
import RouteError from "./pages/RouteError.tsx";
import { ROUTES } from "./utils/app/navigation.ts";

const Dashboard = lazy(() => import("./pages/line-balancing/Dashboard.tsx"));
const LayoutWizard = lazy(() => import("./pages/line-balancing/LayoutWizard.tsx"));
const SavedLayouts = lazy(() => import("./pages/line-balancing/SavedLayouts.tsx"));
const SuggestResults = lazy(() => import("./pages/line-balancing/SuggestResults.tsx"));
const LayoutEditorRoute = lazy(() => import("./pages/line-balancing/LayoutEditorRoute.tsx"));
const LayoutBoard = lazy(() => import("./pages/line-balancing/LayoutBoard.tsx"));
const LayoutAnalytics = lazy(() => import("./pages/line-balancing/LayoutAnalytics.tsx"));
const LayoutReview = lazy(() => import("./pages/line-balancing/LayoutReview.tsx"));
const RulesSettings = lazy(() => import("./pages/line-balancing/RulesSettings.tsx"));
const MasterData = lazy(() => import("./pages/line-balancing/MasterData.tsx"));
// Engine check is hidden from the UI for now (page kept in pages/EngineStatus.tsx).
// To bring it back, uncomment this import, its route below and its NAV_ITEMS entry.
// const EngineStatus = lazy(() => import("./pages/EngineStatus.tsx"));

export const router = createBrowserRouter([
  {
    path: "/",
    element: <RootLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: ROUTES.newLayout.path, element: <LayoutWizard /> },
      { path: ROUTES.savedLayouts.path, element: <SavedLayouts /> },
      // Phase 4d (D12): one editor state per open version, shared by its board and AI Suggest views.
      {
        path: "/layouts/:id",
        element: <LayoutEditorRoute />,
        children: [
          { index: true, element: <Navigate to="board" replace /> },
          { path: "board", element: <LayoutBoard /> },
          { path: "suggest", element: <SuggestResults /> },
          { path: "analytics", element: <LayoutAnalytics /> },
          { path: "review", element: <LayoutReview /> },
        ],
      },
      { path: ROUTES.settings.path, element: <RulesSettings /> },
      { path: ROUTES.data.path, element: <MasterData /> },
      // { path: ROUTES.engineCheck.path, element: <EngineStatus /> }, // hidden: see EngineStatus import above
      { path: "*", element: <NotFound /> },
    ],
  },
], { basename: import.meta.env.BASE_URL }); // Vite `base` (VITE_APP_BASE_URL), e.g. "/nidleLineBalancer/"
