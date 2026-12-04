"use client";

import { useMutation } from "@tanstack/react-query";
import { DownloadIcon, InfoIcon, KeyRoundIcon, TriangleAlertIcon } from "lucide-react";
import { useState, type ReactNode } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ApiError } from "@/features/api/client";
import { useOpenSetupTab, useOpenTestTab } from "@/features/flows/components/flow-tabs";
import { LevelBadge } from "@/features/flows/components/level-badge";
import { SetupGuide } from "@/features/flows/components/setup-guide";
import {
  FLOW_COPY,
  downloadErrorText,
  importNotVerifiedText,
  reviewTestPassedText,
  reviewTestProblemsText,
} from "@/features/flows/copy";
import { downloadFlowExport } from "@/features/flows/queries";
import type { FlowDetail } from "@/features/flows/schemas";
import { useSetupProgress } from "@/features/flows/setup-progress";
import { PLATFORM_COPY, type PlatformExportFile } from "@/features/platforms/platforms";
import { PLATFORM_LABELS, isLivePlatform } from "@/schemas/platform";

/**
 * The fields this dialog reads from the flow. `flow-view.tsx` passes the full
 * `FlowDetail`; the Phase 3d fields (`readiness`, `setupGuide`) are required,
 * and a null `setupGuide` falls back to "no guide".
 */
type ReviewFlow = Pick<
  FlowDetail,
  "id" | "platform" | "explanation" | "importVerified" | "n8nVersion" | "readiness" | "setupGuide" | "latestTestRun"
>;

type TestSummary = FlowDetail["latestTestRun"];

/** A test notice: warning icon, no error styling (design.md "Review dialog"). */
function TestNotice({ children }: { children: string }) {
  return (
    <div
      role="note"
      data-notice="review-test-problems"
      className="flex items-start gap-2 rounded-lg border border-border bg-background p-3 text-sm"
    >
      <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
      <p className="break-words">{children}</p>
    </div>
  );
}

/**
 * "Test result" (Phase 4, D-106): the latest test on mock data. "Open the Test
 * tab" follows in every state except Simulated. A failing test never disables
 * Download.
 */
function TestResultSection({ run, onOpenTestTab }: { run: TestSummary; onOpenTestTab: () => void }) {
  let body: ReactNode;
  if (run === null) {
    body = <p className="text-sm">{FLOW_COPY.reviewNotTested}</p>;
  } else if (run.error !== null) {
    body = <TestNotice>{FLOW_COPY.reviewTestUnfinished}</TestNotice>;
  } else if (!run.passed) {
    body = <TestNotice>{reviewTestProblemsText(run.failedCaseCount, run.caseCount)}</TestNotice>;
  } else if (run.level === "simulated") {
    body = (
      <div className="flex flex-col gap-1.5">
        <LevelBadge level="simulated" />
        <p className="text-sm break-words">{FLOW_COPY.simulatedSentence}</p>
      </div>
    );
  } else {
    body = <p className="text-sm">{reviewTestPassedText(run.coverage.covered, run.coverage.total)}</p>;
  }
  const simulated = run !== null && run.error === null && run.passed && run.level === "simulated";
  return (
    <section className="flex flex-col gap-2" data-section="review-test-result">
      <SectionTitle>{FLOW_COPY.reviewTestHeading}</SectionTitle>
      {body}
      {simulated ? null : (
        <button
          type="button"
          onClick={onOpenTestTab}
          className="w-fit text-sm text-primary underline-offset-4 hover:underline"
        >
          {FLOW_COPY.openTestTab}
        </button>
      )}
    </section>
  );
}

function SectionTitle({ children }: { children: string }) {
  return <h3 className="text-sm font-medium">{children}</h3>;
}

function EffectList({ label, targets }: { label: string; targets: string[] }) {
  if (targets.length === 0) return null;
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-medium text-muted-foreground">{label}</p>
      <ul className="flex list-disc flex-col gap-0.5 pl-5 text-sm">
        {targets.map((target) => (
          <li key={target} className="break-words">
            {target}
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * The dialog body. It is mounted only while the dialog is open, so the
 * confirmation checkbox starts unticked and any earlier error or success line
 * is cleared each time the dialog opens (design.md, Phase 3c).
 */
function ReviewBody({ flow, onClose }: { flow: ReviewFlow; onClose: () => void }) {
  const [confirmed, setConfirmed] = useState(false);
  const download = useMutation({ mutationFn: (file: PlatformExportFile) => downloadFlowExport(flow.id, file) });
  // Phase 5a (OC-27): button and helper by platform; a platform that is not live has no download.
  const copy = isLivePlatform(flow.platform) ? PLATFORM_COPY[flow.platform] : null;
  const errorCode = download.error instanceof ApiError ? download.error.code : null;
  const setupGuide = flow.setupGuide;
  const progress = useSetupProgress(flow.id, setupGuide);
  const openSetupTab = useOpenSetupTab();
  const openTestTab = useOpenTestTab();
  const run = flow.latestTestRun;
  const testFoundProblems = run !== null && !run.passed;
  const explanation = flow.explanation;
  const effects = explanation?.effects;
  const listsEmpty =
    effects !== undefined &&
    effects.readsData.length === 0 &&
    effects.sendsMessages.length === 0 &&
    effects.writesData.length === 0 &&
    effects.callsExternal.length === 0 &&
    effects.repliesToCaller.length === 0;
  const noEffects = listsEmpty && effects !== undefined && !effects.publicTrigger;

  return (
    <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-lg" data-dialog="export-review">
      <DialogHeader>
        <DialogTitle>{FLOW_COPY.reviewBeforeExport}</DialogTitle>
        <DialogDescription>{FLOW_COPY.reviewDescription}</DialogDescription>
      </DialogHeader>

      {explanation !== null && effects !== undefined ? (
        <div className="flex flex-col gap-4">
          <section className="flex flex-col gap-1">
            <SectionTitle>{FLOW_COPY.startsWhen}</SectionTitle>
            <p className="text-sm break-words">{explanation.trigger.text}</p>
          </section>

          <section className="flex flex-col gap-1">
            <SectionTitle>{FLOW_COPY.stepsLabel}</SectionTitle>
            {explanation.steps.length === 0 ? (
              <p className="text-sm text-muted-foreground">{FLOW_COPY.noSteps}</p>
            ) : (
              <ol className="flex flex-col gap-2">
                {explanation.steps.map((step) => (
                  <li key={step.nodeKey}>
                    <p className="text-sm font-medium break-words">
                      {step.position}. {step.title}
                    </p>
                    <p className="text-sm text-muted-foreground break-words">{step.text}</p>
                  </li>
                ))}
              </ol>
            )}
          </section>

          <section className="flex flex-col gap-2">
            <SectionTitle>{FLOW_COPY.effectsHeading}</SectionTitle>
            {effects.publicTrigger ? (
              <div
                role="note"
                data-notice="review-public-trigger"
                className="flex items-start gap-2 rounded-lg border border-border bg-background p-3 text-sm"
              >
                <TriangleAlertIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                <div className="flex flex-col gap-1">
                  <p className="break-words">{FLOW_COPY.publicTriggerNotice}</p>
                  <p className="text-muted-foreground break-words">{FLOW_COPY.publicTriggerAdvice}</p>
                </div>
              </div>
            ) : null}
            {noEffects ? (
              <p className="text-sm text-muted-foreground">{FLOW_COPY.noEffects}</p>
            ) : (
              <>
                <EffectList label={FLOW_COPY.readsDataLabel} targets={effects.readsData} />
                <EffectList label={FLOW_COPY.sendsMessagesLabel} targets={effects.sendsMessages} />
                <EffectList label={FLOW_COPY.writesDataLabel} targets={effects.writesData} />
                <EffectList label={FLOW_COPY.callsLabel} targets={effects.callsExternal} />
                <EffectList label={FLOW_COPY.repliesToCallerLabel} targets={effects.repliesToCaller} />
              </>
            )}
          </section>

          <TestResultSection
            run={run}
            onOpenTestTab={() => {
              onClose();
              openTestTab?.();
            }}
          />

          {setupGuide !== null ? (
            <section className="flex flex-col gap-2" data-section="review-setup-guide">
              <SectionTitle>{FLOW_COPY.setupGuideTab}</SectionTitle>
              <SetupGuide
                mode="compact"
                guide={setupGuide}
                progress={progress}
                readiness={flow.readiness}
                onOpenFullGuide={() => {
                  onClose();
                  openSetupTab?.();
                }}
              />
            </section>
          ) : (
            <section className="flex flex-col gap-2">
              <SectionTitle>{FLOW_COPY.fillInHeading}</SectionTitle>
              {explanation.needs.length === 0 ? (
                <p className="text-sm text-muted-foreground">{FLOW_COPY.nothingToFillIn}</p>
              ) : (
                <ul className="flex flex-col gap-1.5 text-sm">
                  {explanation.needs.map((need) => (
                    <li key={`${need.kind}:${need.label}`} className="flex items-start gap-2">
                      {need.kind === "credential" ? (
                        <KeyRoundIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
                      ) : null}
                      <div className="min-w-0">
                        {need.kind === "placeholder" ? (
                          <span className="font-mono text-xs break-all">{need.label}</span>
                        ) : (
                          <span className="break-words">{need.label}</span>
                        )}
                        <p className="text-xs text-muted-foreground break-words">{need.detail}</p>
                      </div>
                    </li>
                  ))}
                </ul>
              )}
            </section>
          )}
        </div>
      ) : null}

      {flow.importVerified ? null : (
        <div
          role="note"
          data-notice="review-import-not-verified"
          className="flex items-start gap-2 rounded-lg border border-border bg-background p-3 text-sm"
        >
          <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p>{importNotVerifiedText(flow.n8nVersion)}</p>
        </div>
      )}

      <label className="flex items-start gap-2 text-sm">
        <input
          type="checkbox"
          className="mt-0.5 size-4 shrink-0 accent-primary"
          checked={confirmed}
          onChange={(event) => setConfirmed(event.target.checked)}
        />
        <span className="break-words">
          {testFoundProblems ? FLOW_COPY.reviewCheckboxTestProblems : FLOW_COPY.reviewCheckbox}
        </span>
      </label>

      {download.isError ? (
        <p role="alert" data-notice="review-download-error" className="text-sm text-primary">
          {downloadErrorText(errorCode)}
        </p>
      ) : null}
      {download.isSuccess ? (
        <p role="status" data-notice="review-downloaded" className="text-sm text-muted-foreground">
          {FLOW_COPY.downloaded}
        </p>
      ) : null}

      <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
        <Button type="button" variant="outline" onClick={onClose}>
          {FLOW_COPY.cancel}
        </Button>
        {copy === null ? null : (
          <Button type="button" disabled={!confirmed || download.isPending} onClick={() => download.mutate(copy.exportFile)}>
            <DownloadIcon aria-hidden="true" />
            {download.isPending ? FLOW_COPY.downloadPending : copy.exportButton}
          </Button>
        )}
      </div>
      <p className="text-xs text-muted-foreground">
        {copy === null ? `Export for ${PLATFORM_LABELS[flow.platform]} is coming soon.` : copy.importHelper}
      </p>
    </DialogContent>
  );
}

/**
 * "Review before export" dialog (design.md, Phase 3c / D-76): what starts the
 * flow, its steps, its effects, what to fill in after import, the verification
 * notice, a confirmation checkbox, and the download. The export route is
 * unchanged; the dialog is a reading step, not a security control.
 */
export function ExportReviewDialog({
  open,
  onOpenChange,
  flow,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  flow: ReviewFlow;
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? <ReviewBody flow={flow} onClose={() => onOpenChange(false)} /> : null}
    </Dialog>
  );
}
