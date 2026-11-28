// Placeholder for a screen that a later Phase 4 sub-phase delivers.
// Content comes from the route table, so it always states the correct sub-phase.
import { useParams } from "react-router-dom";
import { Hammer } from "lucide-react";
import EmptyState from "../common/EmptyState.tsx";
import PageHeader from "../common/PageHeader.tsx";
import { ROUTES, type RouteKey } from "../../utils/app/navigation.ts";

export default function PlannedScreen({ routeKey }: { routeKey: RouteKey }) {
  const route = ROUTES[routeKey];
  const { id } = useParams();
  return (
    <>
      <PageHeader title={route.title} description={route.description} />
      <EmptyState
        icon={Hammer}
        title={`Coming in Phase ${route.phase}`}
        message={
          <>
            This screen is part of the approved Phase 4 plan and is delivered in sub-phase <b>{route.phase}</b>.
            {id !== undefined && (
              <span className="mt-2 block">
                Layout id: <code className="rounded bg-gray-100 px-1 py-0.5 text-xs dark:bg-gray-800">{id}</code>
              </span>
            )}
          </>
        }
      />
    </>
  );
}
