"use client";

import {
  CheckIcon,
  CircleAlertIcon,
  CornerUpLeftIcon,
  DatabaseIcon,
  GlobeIcon,
  InfoIcon,
  MinusIcon,
  OctagonAlertIcon,
  SendIcon,
  Table2Icon,
  XCircleIcon,
  type LucideIcon,
} from "lucide-react";

import { FLOW_COPY, actionCountText } from "@/features/flows/copy";
import type { DataPreview, StepAction, TestProblem, TestStepResult } from "@/schemas/test-run";
import { cn } from "@/lib/utils";

/**
 * Pieces of a test step shared by the Test tab's case card and the replay
 * side panel (docs/design.md "Test tab" and "Test replay"). Every server
 * string is rendered as plain text; icons are decorative and carry a word.
 */

export const STEP_STATUS_ICON: Readonly<Record<TestStepResult["status"], LucideIcon>> = {
  passed: CheckIcon,
  failed: XCircleIcon,
  not_reached: MinusIcon,
  stopped: OctagonAlertIcon,
};

export const STEP_STATUS_LABEL: Readonly<Record<TestStepResult["status"], string>> = {
  passed: FLOW_COPY.stepRan,
  failed: FLOW_COPY.stepProblem,
  not_reached: FLOW_COPY.stepNotReached,
  stopped: FLOW_COPY.stepStopped,
};

/** Status icon colour as in the case card. */
export function stepStatusIconClass(status: TestStepResult["status"]): string {
  if (status === "failed") return "text-primary";
  if (status === "not_reached") return "text-muted-foreground";
  return "text-foreground";
}

const ACTION_ICON: Readonly<Record<StepAction["kind"], LucideIcon>> = {
  send: SendIcon,
  write: DatabaseIcon,
  read: Table2Icon,
  call: GlobeIcon,
  reply: CornerUpLeftIcon,
};

/** Short node types that branch: their steps show "Took: …". */
export const BRANCH_NODE_TYPES: ReadonlySet<string> = new Set(["if", "switch", "filter"]);

export type PreviewName = "Input" | "Output" | "Sample input" | "Data in" | "Data out";

export function Preview({
  name,
  preview,
  compact = false,
}: {
  name: PreviewName;
  preview: DataPreview | null;
  /** 160 px max height (replay side panel) instead of 240 px. */
  compact?: boolean;
}) {
  if (preview === null) {
    return <p className="text-xs text-muted-foreground">{FLOW_COPY.previewNotKept}</p>;
  }
  return (
    <div className="flex flex-col gap-1">
      <pre
        tabIndex={0}
        aria-label={`${name} preview`}
        className={cn(
          "overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-xs break-words whitespace-pre-wrap",
          compact ? "max-h-40" : "max-h-60",
        )}
      >
        {preview.text}
      </pre>
      {preview.truncated ? <p className="text-xs text-muted-foreground">{FLOW_COPY.previewCut}</p> : null}
    </div>
  );
}

export function ActionBox({ action }: { action: StepAction }) {
  const Icon = ACTION_ICON[action.kind];
  return (
    <div className="mt-2 flex flex-col gap-1.5 rounded-lg bg-surface-2 p-3" data-action-kind={action.kind}>
      <p className="flex items-start gap-2 text-sm">
        <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        <span className="break-words">
          {action.text}
          {action.count > 1 ? actionCountText(action.count) : null}
        </span>
      </p>
      {action.fields.length > 0 ? (
        <dl className="flex flex-col gap-1 pl-6 text-sm">
          {action.fields.map((field) => (
            <div key={field.name} className="flex flex-wrap gap-x-2">
              <dt className="text-muted-foreground">{field.name}</dt>
              <dd className="font-mono text-xs break-all">{field.value}</dd>
            </div>
          ))}
        </dl>
      ) : null}
      <p className="pl-6 text-xs text-muted-foreground">
        {action.kind === "read" ? FLOW_COPY.sampleRowsUsed : FLOW_COPY.nothingSent}
      </p>
    </div>
  );
}

export function ProblemList({ problems }: { problems: readonly TestProblem[] }) {
  return (
    <>
      {problems.map((problem, index) => {
        const error = problem.severity === "error";
        const ProblemIcon = error ? CircleAlertIcon : InfoIcon;
        return (
          <p
            key={`${problem.rule}-${index}`}
            data-severity={problem.severity}
            className={cn("flex items-start gap-2 text-sm", error ? "text-primary" : "text-muted-foreground")}
          >
            <ProblemIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
            <span className="break-words">{problem.text}</span>
          </p>
        );
      })}
    </>
  );
}
