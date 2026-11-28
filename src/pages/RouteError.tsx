// Shown when a page throws while rendering, instead of a blank screen.
import { Link, isRouteErrorResponse, useRouteError } from "react-router-dom";
import { TriangleAlert } from "lucide-react";
import EmptyState from "../components/common/EmptyState.tsx";

export default function RouteError() {
  const error = useRouteError();
  const message = isRouteErrorResponse(error)
    ? `${error.status} ${error.statusText}`
    : error instanceof Error
      ? error.message
      : "Unknown error";
  return (
    <div className="p-6">
      <EmptyState icon={TriangleAlert} title="Something went wrong on this page" message={message}>
        <Link to="/" className="rounded-md bg-[#7367f0] px-4 py-2 text-sm font-semibold text-white hover:bg-[#6558e8]">
          Go to the dashboard
        </Link>
      </EmptyState>
    </div>
  );
}
