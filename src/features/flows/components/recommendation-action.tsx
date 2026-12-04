"use client";

import { CheckIcon, Loader2Icon, WorkflowIcon } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState } from "react";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import type { Recommendation } from "@/features/analysis/schemas";
import { ApiError } from "@/features/api/client";
import { GenerateErrorNotice } from "@/features/flows/components/generate-error-notice";
import { StaleAnalysisDialog } from "@/features/flows/components/stale-analysis-dialog";
import { FLOW_COPY } from "@/features/flows/copy";
import { useGenerate } from "@/features/flows/queries";
import { PlatformPickerDialog } from "@/features/platforms/components/platform-picker-dialog";
import { PlatformTag } from "@/features/platforms/components/platform-tag";
import { PLATFORM_UI_COPY, showGenerateButton } from "@/features/platforms/platforms";
import { saveLastPlatform } from "@/features/platforms/platform-storage";
import { PLATFORM_LABELS, type LivePlatformId } from "@/schemas/platform";

const linkClass = "text-sm text-primary underline-offset-4 hover:underline";
const flowHref = (flowId: string) => `/flows/${encodeURIComponent(flowId)}`;

type RecommendationFlow = Recommendation["flows"][number];

const Dot = () => (
  <span aria-hidden="true" className="text-muted-foreground">
    ·
  </span>
);

/** One row per existing flow, by platform (design.md "Card action area", D-133). */
function FlowRow({ flow }: { flow: RecommendationFlow }) {
  const label = PLATFORM_LABELS[flow.platform];
  const href = flowHref(flow.flowId);
  return (
    <div className="flex flex-wrap items-center gap-2" data-flow-row={flow.platform} data-flow-status={flow.status}>
      <PlatformTag platform={flow.platform} />
      <Dot />
      {flow.status === "ready" ? (
        <>
          <Badge variant="outline" className="rounded-lg border-primary text-primary">
            <CheckIcon aria-hidden="true" />
            {PLATFORM_UI_COPY.rowReady}
          </Badge>
          <Dot />
          <Link href={href} className={linkClass} aria-label={PLATFORM_UI_COPY.rowViewName(label)}>
            {PLATFORM_UI_COPY.rowView}
          </Link>
        </>
      ) : flow.status === "generating" ? (
        <>
          <Badge variant="secondary">
            <Loader2Icon aria-hidden="true" className="animate-spin motion-reduce:animate-none" />
            {PLATFORM_UI_COPY.rowGenerating}
          </Badge>
          <Dot />
          <Link href={href} className={linkClass} aria-label={PLATFORM_UI_COPY.rowViewProgressName(label)}>
            {PLATFORM_UI_COPY.rowViewProgress}
          </Link>
        </>
      ) : (
        <>
          <span className="text-sm text-muted-foreground">{PLATFORM_UI_COPY.rowFailed}</span>
          <Dot />
          <Link href={href} className={linkClass} aria-label={PLATFORM_UI_COPY.rowViewDetailsName(label)}>
            {PLATFORM_UI_COPY.rowViewDetails}
          </Link>
        </>
      )}
    </div>
  );
}

/**
 * Action area at the bottom of a recommendation card (design.md "Card action
 * area", D-42, D-133): one row per platform flow from `flows`, then "Generate
 * flow", which opens the platform pop-up. Never reads the deprecated
 * `status` / `flowId`.
 */
export function RecommendationAction({
  recommendation,
  projectId,
  analysisCommitSha,
}: {
  recommendation: Pick<Recommendation, "id" | "platformSupport" | "flows">;
  projectId: string;
  analysisCommitSha: string | null;
}) {
  const { id, platformSupport, flows } = recommendation;
  const router = useRouter();
  const generate = useGenerate();
  const [pickerOpen, setPickerOpen] = useState(false);
  const [stalePlatform, setStalePlatform] = useState<LivePlatformId | null>(null);
  // Guards against a second click before React re-renders (R3bu-1).
  const inFlight = useRef(false);

  const start = (platform: LivePlatformId, allowStale: boolean) => {
    if (inFlight.current || generate.isPending) return;
    inFlight.current = true;
    generate.mutate(
      allowStale ? { recommendationId: id, platform, allowStale: true } : { recommendationId: id, platform },
      {
        onSuccess: ({ flowIds }) => {
          // Remember the choice only after HTTP 202 (blocked storage changes nothing).
          saveLastPlatform(projectId, platform);
          setPickerOpen(false);
          const created = flowIds[0];
          if (created !== undefined) router.push(flowHref(created));
        },
        onError: (error) => {
          // The stale case closes the pop-up and asks first; "Generate anyway" repeats with allowStale.
          if (!allowStale && error instanceof ApiError && error.code === "PROJECT_STALE_ANALYSIS") {
            setPickerOpen(false);
            setStalePlatform(platform);
          }
        },
        onSettled: () => {
          inFlight.current = false;
        },
      },
    );
  };

  const openPicker = () => {
    generate.reset();
    setPickerOpen(true);
  };
  const onPickerOpenChange = (open: boolean) => {
    if (!open) generate.reset();
    setPickerOpen(open);
  };
  const generateAnyway = () => {
    if (stalePlatform === null) return;
    const platform = stalePlatform;
    setStalePlatform(null);
    start(platform, true);
  };

  const showButton = showGenerateButton(platformSupport, flows);

  return (
    <div className="flex flex-col gap-2" data-action="platforms">
      {flows.map((flow) => (
        <FlowRow key={flow.platform} flow={flow} />
      ))}
      {showButton ? (
        <div className="flex flex-wrap items-center gap-3">
          <Button type="button" disabled={generate.isPending} onClick={openPicker}>
            <WorkflowIcon aria-hidden="true" />
            {FLOW_COPY.generate}
          </Button>
        </div>
      ) : null}
      {/* Errors from "Generate anyway" (the pop-up is closed then). */}
      {!pickerOpen && generate.isError ? <GenerateErrorNotice error={generate.error} /> : null}
      <PlatformPickerDialog
        projectId={projectId}
        recommendationId={id}
        platformSupport={platformSupport}
        flows={flows}
        open={pickerOpen}
        onOpenChange={onPickerOpenChange}
        onGenerate={(platform) => start(platform, false)}
        pending={generate.isPending}
        error={generate.isError ? generate.error : null}
      />
      <StaleAnalysisDialog
        open={stalePlatform !== null}
        onOpenChange={(open) => {
          if (!open) setStalePlatform(null);
        }}
        projectId={projectId}
        analysisCommitSha={analysisCommitSha}
        onGenerateAnyway={generateAnyway}
        pending={generate.isPending}
      />
    </div>
  );
}
