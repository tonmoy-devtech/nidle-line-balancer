// All routes, nested under RootLayout (nidleweb-react pattern). Paths come from
// utils/app/navigation.ts so the sidebar, titles and routes never disagree.
import { createBrowserRouter } from "react-router-dom";
import RootLayout from "./layouts/RootLayout.tsx";
import Dashboard from "./pages/line-balancing/Dashboard.tsx";
import LayoutWizard from "./pages/line-balancing/LayoutWizard.tsx";
import SavedLayouts from "./pages/line-balancing/SavedLayouts.tsx";
import SuggestResults from "./pages/line-balancing/SuggestResults.tsx";
import LayoutBoard from "./pages/line-balancing/LayoutBoard.tsx";
import LayoutAnalytics from "./pages/line-balancing/LayoutAnalytics.tsx";
import LayoutReview from "./pages/line-balancing/LayoutReview.tsx";
import RulesSettings from "./pages/line-balancing/RulesSettings.tsx";
import MasterData from "./pages/line-balancing/MasterData.tsx";
import EngineStatus from "./pages/EngineStatus.tsx";
import NotFound from "./pages/NotFound.tsx";
import RouteError from "./pages/RouteError.tsx";
import { ROUTES } from "./utils/app/navigation.ts";

export const router = createBrowserRouter([
  {
    path: "/",
    element: <RootLayout />,
    errorElement: <RouteError />,
    children: [
      { index: true, element: <Dashboard /> },
      { path: ROUTES.newLayout.path, element: <LayoutWizard /> },
      { path: ROUTES.savedLayouts.path, element: <SavedLayouts /> },
      { path: ROUTES.suggest.path, element: <SuggestResults /> },
      { path: ROUTES.board.path, element: <LayoutBoard /> },
      { path: ROUTES.analytics.path, element: <LayoutAnalytics /> },
      { path: ROUTES.review.path, element: <LayoutReview /> },
      { path: ROUTES.settings.path, element: <RulesSettings /> },
      { path: ROUTES.data.path, element: <MasterData /> },
      { path: ROUTES.engineCheck.path, element: <EngineStatus /> },
      { path: "*", element: <NotFound /> },
    ],
  },
]);
