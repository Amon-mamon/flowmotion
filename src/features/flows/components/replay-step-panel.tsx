"use client";

import { ArrowDownIcon } from "lucide-react";
import type { ReactNode } from "react";

import {
  ActionBox,
  BRANCH_NODE_TYPES,
  Preview,
  ProblemList,
  STEP_STATUS_ICON,
  STEP_STATUS_LABEL,
  stepStatusIconClass,
} from "@/features/flows/components/step-details";
import {
  FLOW_COPY,
  previewHeadingText,
  replayProgressText,
  replayStepRowText,
  replaySummaryText,
  stepItemsText,
  stepTookText,
} from "@/features/flows/copy";
import { shortNodeType } from "@/features/flows/node-type";
import type { ReplayState } from "@/features/flows/replay/machine";
import type { ReplayTimeline } from "@/features/flows/replay/timeline";
import type { FlowDetail } from "@/features/flows/schemas";
import type { TestCaseResult, TestStepResult } from "@/schemas/test-run";
import { cn } from "@/lib/utils";

/**
 * Replay side panel (design.md "Test replay", side panel). Shows the running
 * or settled step, a selected node, or the end summary; under reduced motion it
 * starts with the "Steps" list. Every server string is plain text.
 */

/**
 * End summary sentence(s) of a case (design.md "Test replay", finished). It
 * counts the case's steps on the canvas (`timeline.stepOf`), the same set the
 * progress "Step k of n" and the live region count (R4b-4).
 */
export function caseSummaryText(testCase: TestCaseResult, timeline: ReplayTimeline): string {
  const steps = [...timeline.stepOf.values()];
  const ran = steps.filter((step) => step.status !== "not_reached");
  const stopped = testCase.stopped ? steps.find((step) => step.status === "stopped") : undefined;
  return replaySummaryText({
    passed: testCase.passed,
    ran: ran.length,
    failed: ran.filter((step) => step.status === "failed").length,
    stoppedAt: stopped?.label ?? null,
    notReached: steps.length - ran.length,
  });
}

/** The node the panel shows: the selected node, else the current step while the replay is not finished. */
export function shownNodeKey(timeline: ReplayTimeline, state: ReplayState): string | null {
  if (state.selectedKey !== null) return state.selectedKey;
  if (state.phase === "done") return null;
  return timeline.beats[state.beat]?.nodeKey ?? null;
}

function Heading({ progress, label, nodeType }: { progress: string | null; label: string; nodeType: string }) {
  return (
    <div className="flex flex-col gap-0.5">
      {progress !== null ? <p className="text-xs text-muted-foreground tabular-nums">{progress}</p> : null}
      <h4 className="text-sm font-medium break-words">{label}</h4>
      <p className="font-mono text-xs text-muted-foreground break-all">{shortNodeType(nodeType)}</p>
    </div>
  );
}

function DataBlock({ name, count, preview }: { name: "Data in" | "Data out"; count: number; preview: TestStepResult["input"] }) {
  return (
    <div className="flex flex-col gap-1">
      <p className="text-xs font-medium text-muted-foreground">{previewHeadingText(name, count)}</p>
      <Preview name={name} preview={preview} compact />
    </div>
  );
}

function SettledStep({
  step,
  progress,
  isTrigger,
  trigger,
}: {
  step: TestStepResult;
  progress: string | null;
  isTrigger: boolean;
  trigger: TestCaseResult["trigger"];
}) {
  const Icon = STEP_STATUS_ICON[step.status];
  const isBranch = BRANCH_NODE_TYPES.has(shortNodeType(step.nodeType));
  return (
    <div className="flex flex-col gap-3" data-panel-view="step" data-status={step.status}>
      <Heading progress={progress} label={step.label} nodeType={step.nodeType} />
      <div className="flex flex-col gap-1">
        <p className="flex items-center gap-1.5 text-xs">
          <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", stepStatusIconClass(step.status))} />
          <span>{STEP_STATUS_LABEL[step.status]}</span>
        </p>
        <p className="text-xs text-muted-foreground">{stepItemsText(step.itemsIn, step.itemsOut)}</p>
        {isBranch || step.branchesTaken.length > 0 ? (
          <p className="text-xs text-muted-foreground">{stepTookText(step.branchesTaken)}</p>
        ) : null}
      </div>
      <ProblemList problems={step.problems} />
      {step.action !== null ? <ActionBox action={step.action} /> : null}
      {isTrigger ? (
        <>
          <div className="flex flex-col gap-1">
            <p className="text-xs font-medium text-muted-foreground">{FLOW_COPY.sampleInputLabel}</p>
            <Preview name="Sample input" preview={trigger} compact />
          </div>
          <DataBlock name="Data out" count={step.output?.itemCount ?? step.itemsOut} preview={step.output} />
        </>
      ) : (
        <>
          <DataBlock name="Data in" count={step.input?.itemCount ?? step.itemsIn} preview={step.input} />
          <ArrowDownIcon aria-hidden="true" className="size-4 self-center text-muted-foreground" />
          <DataBlock name="Data out" count={step.output?.itemCount ?? step.itemsOut} preview={step.output} />
        </>
      )}
    </div>
  );
}

function StepList({
  steps,
  activeKey,
  onSelectStep,
}: {
  steps: readonly TestStepResult[];
  activeKey: string | null;
  onSelectStep: (nodeKey: string) => void;
}) {
  return (
    <div className="flex flex-col gap-2" data-panel-view="steps">
      <h4 className="text-sm font-medium">{FLOW_COPY.replaySteps}</h4>
      <ol className="flex flex-col gap-1">
        {steps.map((step) => {
          const Icon = STEP_STATUS_ICON[step.status];
          const active = step.nodeKey === activeKey;
          return (
            <li key={step.nodeKey}>
              <button
                type="button"
                aria-current={active ? "true" : undefined}
                data-step-row={step.nodeKey}
                onClick={() => onSelectStep(step.nodeKey)}
                className={cn(
                  "flex w-full flex-col items-start gap-0.5 rounded-md border-l-2 px-2 py-1 text-left text-sm hover:bg-surface-2",
                  active ? "border-primary" : "border-transparent",
                  step.status === "not_reached" && "text-muted-foreground",
                )}
              >
                <span className="break-words">{replayStepRowText(step.position, step.label)}</span>
                <span className="flex items-center gap-1.5 text-xs">
                  <Icon aria-hidden="true" className={cn("size-3.5 shrink-0", stepStatusIconClass(step.status))} />
                  <span>{STEP_STATUS_LABEL[step.status]}</span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
    </div>
  );
}

export function ReplayStepPanel({
  flow,
  testCase,
  timeline,
  state,
  reducedMotion,
  onSelectStep,
}: {
  flow: Pick<FlowDetail, "nodes">;
  testCase: TestCaseResult;
  timeline: ReplayTimeline;
  state: ReplayState;
  reducedMotion: boolean;
  onSelectStep: (nodeKey: string) => void;
}) {
  const key = shownNodeKey(timeline, state);
  const total = timeline.beats.length;
  // Canvas steps only, like the progress and the end summary (R4b-4).
  const steps = [...timeline.stepOf.values()].sort((a, b) => a.position - b.position);

  let body: ReactNode;
  if (key === null) {
    body = (
      <div className="flex flex-col gap-2" data-panel-view="finished">
        <h4 className="text-sm font-medium">{FLOW_COPY.replayFinishedHeading}</h4>
        <p className="text-sm break-words">{caseSummaryText(testCase, timeline)}</p>
        <p className="text-xs text-muted-foreground">{FLOW_COPY.replaySelectHint}</p>
      </div>
    );
  } else {
    const node = flow.nodes.find((entry) => entry.key === key);
    const step = timeline.stepOf.get(key);
    const beat = timeline.beatOf.get(key);
    const progress = beat === undefined ? null : replayProgressText(beat + 1, total);
    const running =
      state.selectedKey === null && state.phase === "running" && beat === state.beat && !reducedMotion;
    if (step === undefined) {
      body =
        node === undefined ? null : (
          <div data-panel-view="node">
            <Heading progress={null} label={node.label} nodeType={node.nodeType} />
          </div>
        );
    } else if (step.status === "not_reached") {
      body = (
        <div className="flex flex-col gap-3" data-panel-view="not-reached">
          <Heading progress={null} label={step.label} nodeType={step.nodeType} />
          <p className="text-sm text-muted-foreground">{FLOW_COPY.replayNotReached}</p>
        </div>
      );
    } else if (running) {
      body = (
        <div className="flex flex-col gap-3" data-panel-view="running">
          <Heading progress={progress} label={step.label} nodeType={step.nodeType} />
          <p className="text-sm text-muted-foreground">{FLOW_COPY.replayRunningStep}</p>
        </div>
      );
    } else {
      body = (
        <SettledStep
          step={step}
          progress={progress}
          isTrigger={node?.isTrigger ?? false}
          trigger={testCase.trigger}
        />
      );
    }
  }

  return (
    <aside
      aria-label={FLOW_COPY.replayStepDetails}
      className="flex min-w-0 flex-col gap-4 rounded-xl border border-border bg-background p-4"
    >
      {reducedMotion ? <StepList steps={steps} activeKey={key} onSelectStep={onSelectStep} /> : null}
      {body}
    </aside>
  );
}
