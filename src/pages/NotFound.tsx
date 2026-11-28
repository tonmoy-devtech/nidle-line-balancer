import { Link, useLocation } from "react-router-dom";
import { SearchX } from "lucide-react";
import EmptyState from "../components/common/EmptyState.tsx";
import { ROUTES } from "../utils/app/navigation.ts";

export default function NotFound() {
  const { pathname } = useLocation();
  return (
    <EmptyState
      icon={SearchX}
      title="Page not found"
      message={<>There is no page at <code className="rounded bg-gray-100 px-1 py-0.5 text-xs dark:bg-gray-800">{pathname}</code>.</>}
    >
      <Link to={ROUTES.dashboard.path} className="rounded-md bg-[#7367f0] px-4 py-2 text-sm font-semibold text-white hover:bg-[#6558e8]">
        Go to the dashboard
      </Link>
    </EmptyState>
  );
}
