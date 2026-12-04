"use client";

import { AlertCircleIcon, CheckIcon, Loader2Icon, type LucideIcon } from "lucide-react";
import Link from "next/link";

import { Skeleton } from "@/components/ui/skeleton";
import { CategoryBadge } from "@/features/automation/components/category-badge";
import { SizeBadge } from "@/features/automation/components/size-badge";
import { FLOW_COPY } from "@/features/flows/copy";
import { LevelBadge, TestProblemsBadge } from "@/features/flows/components/level-badge";
import type { FlowStatus, FlowSummary } from "@/features/flows/schemas";
import { PlatformTag } from "@/features/platforms/components/platform-tag";
import { formatDate } from "@/hooks/use-format-date";

/** Most rows `GET /api/flows` returns (contract: newest first, max 20). */
export const FLOW_LIST_MAX = 20;

const STATUS: Readonly<Record<FlowStatus, { label: string; Icon: LucideIcon; iconClass: string }>> = {
  generating: { label: FLOW_COPY.statusGenerating, Icon: Loader2Icon, iconClass: "animate-spin text-muted-foreground" },
  ready: { label: FLOW_COPY.statusReady, Icon: CheckIcon, iconClass: "text-primary" },
  failed: { label: FLOW_COPY.statusFailed, Icon: AlertCircleIcon, iconClass: "text-primary" },
};

/** Row skeletons shown while the flow list loads. */
export function FlowListSkeleton() {
  return (
    <div role="status" aria-busy="true" aria-label={FLOW_COPY.loadingFlows} className="flex flex-col gap-2">
      {Array.from({ length: 3 }, (_, i) => (
        <Skeleton key={i} className="h-14 w-full rounded-xl" />
      ))}
    </div>
  );
}

/**
 * Flow rows shared by the dashboard "Recent flows" box and the Flows page
 * (design.md): name with the category badge and, when the flow has a size, the
 * size badge after it; repo full name in mono, status (icon plus text), created
 * date; each row links to its flow page. All values render as plain text.
 */
export function FlowList({ flows }: { flows: readonly FlowSummary[] }) {
  return (
    <ul className="flex flex-col gap-2">
      {flows.slice(0, FLOW_LIST_MAX).map((flow) => {
        const { label, Icon, iconClass } = STATUS[flow.status];
        return (
          <li key={flow.id}>
            <Link
              href={`/flows/${encodeURIComponent(flow.id)}`}
              data-flow={flow.id}
              className="flex flex-col gap-2 rounded-xl border border-border bg-card p-4 transition-colors hover:border-primary focus-visible:border-ring focus-visible:outline-none sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="flex min-w-0 flex-col gap-0.5">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <span className="min-w-0 max-w-full truncate font-medium">{flow.name}</span>
                  <PlatformTag platform={flow.platform} />
                  <CategoryBadge category={flow.category} />
                  {flow.size === null ? null : <SizeBadge size={flow.size} />}
                </div>
                <span className="truncate font-mono text-xs text-muted-foreground">{flow.repoFullName}</span>
              </div>
              <div className="flex shrink-0 flex-wrap items-center gap-4 text-sm">
                <span className="inline-flex items-center gap-1.5" data-status={flow.status}>
                  <Icon aria-hidden="true" className={`size-4 ${iconClass}`} />
                  {label}
                </span>
                {flow.status === "ready" ? (
                  <>
                    <LevelBadge level={flow.testLevel ?? "valid"} compact />
                    {flow.testPassed === false ? <TestProblemsBadge /> : null}
                  </>
                ) : null}
                <span className="text-muted-foreground">{formatDate(flow.createdAt)}</span>
              </div>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
