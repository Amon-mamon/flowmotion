"use client";

import { WorkflowIcon } from "lucide-react";
import Link from "next/link";

import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { PageHeader } from "@/components/shared/page-header";
import { buttonVariants } from "@/components/ui/button";
import { FLOW_LIST_MAX, FlowList, FlowListSkeleton } from "@/features/flows/components/flow-list";
import { FLOW_COPY } from "@/features/flows/copy";
import { useFlows } from "@/features/flows/queries";

function FlowsBody() {
  const flows = useFlows();

  if (flows.isPending) return <FlowListSkeleton />;
  if (flows.isError) {
    return <ErrorState title={FLOW_COPY.flowsLoadFailed} error={flows.error} onRetry={() => void flows.refetch()} />;
  }
  if (flows.data.length === 0) {
    return (
      <EmptyState
        icon={<WorkflowIcon />}
        title={FLOW_COPY.noFlows}
        description={FLOW_COPY.noFlowsDescription}
        action={
          <Link href="/dashboard" className={buttonVariants({ variant: "outline" })}>
            {FLOW_COPY.goToDashboard}
          </Link>
        }
      />
    );
  }

  return (
    <div className="flex flex-col gap-3">
      <FlowList flows={flows.data} />
      {flows.data.length === FLOW_LIST_MAX ? (
        <p className="text-sm text-muted-foreground">{FLOW_COPY.flowsLimitNote}</p>
      ) : null}
    </div>
  );
}

/** Flows page (`/flows`, owner request 2026-11-27): every flow, newest first. */
export function FlowsView() {
  return (
    <>
      <PageHeader title={FLOW_COPY.flowsPageTitle} description={FLOW_COPY.flowsPageDescription} />
      <section aria-label={FLOW_COPY.flowsPageTitle}>
        <FlowsBody />
      </section>
    </>
  );
}
