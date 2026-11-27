"use client";

import { WorkflowIcon } from "lucide-react";

import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { FlowList, FlowListSkeleton } from "@/features/flows/components/flow-list";
import { FLOW_COPY } from "@/features/flows/copy";
import { useFlows } from "@/features/flows/queries";

/** "No flows yet" empty state (design.md Dashboard "Recent flows"). */
export function RecentFlowsEmpty() {
  return <EmptyState icon={<WorkflowIcon />} title={FLOW_COPY.noFlows} description={FLOW_COPY.noFlowsDescription} />;
}

/**
 * Dashboard "Recent flows" (design.md, Phase 3b): up to 20 rows from
 * `GET /api/flows`, each linking to its flow page. Names and repo names are
 * plain text.
 */
export function RecentFlows() {
  const flows = useFlows();

  if (flows.isPending) return <FlowListSkeleton />;
  if (flows.isError) {
    return <ErrorState title={FLOW_COPY.flowsLoadFailed} error={flows.error} onRetry={() => void flows.refetch()} />;
  }
  if (flows.data.length === 0) return <RecentFlowsEmpty />;

  return <FlowList flows={flows.data} />;
}
