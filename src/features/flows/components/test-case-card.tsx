"use client";

import {
  CheckIcon,
  ChevronDownIcon,
  CircleAlertIcon,
  CircleCheckIcon,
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
import { useState } from "react";

import {
  FLOW_COPY,
  actionCountText,
  previewHeadingText,
  stepItemsText,
  stepTookText,
} from "@/features/flows/copy";
import { shortNodeType } from "@/features/flows/node-type";
import type { DataPreview, StepAction, TestCaseResult, TestStepResult } from "@/schemas/test-run";
import { cn } from "@/lib/utils";

/**
 * One test case on the flow page's Test tab (docs/design.md "Test tab",
 * Phase 4). Every server string is rendered as plain text; the status icons are
 * decorative and always carry a word.
 */

const STATUS_ICON: Readonly<Record<TestStepResult["status"], LucideIcon>> = {
  passed: CheckIcon,
  failed: XCircleIcon,
  not_reached: MinusIcon,
  stopped: OctagonAlertIcon,
};

const STATUS_LABEL: Readonly<Record<TestStepResult["status"], string>> = {
  passed: FLOW_COPY.stepRan,
  failed: FLOW_COPY.stepProblem,
  not_reached: FLOW_COPY.stepNotReached,
  stopped: FLOW_COPY.stepStopped,
};

const ACTION_ICON: Readonly<Record<StepAction["kind"], LucideIcon>> = {
  send: SendIcon,
  write: DatabaseIcon,
  read: Table2Icon,
  call: GlobeIcon,
  reply: CornerUpLeftIcon,
};

const BRANCH_NODE_TYPES = new Set(["if", "switch", "filter"]);

function Preview({
  name,
  preview,
}: {
  name: "Input" | "Output" | "Sample input";
  preview: DataPreview | null;
}) {
  if (preview === null) {
    return <p className="text-xs text-muted-foreground">{FLOW_COPY.previewNotKept}</p>;
  }
  return (
    <div className="flex flex-col gap-1">
      <pre
        tabIndex={0}
        aria-label={`${name} preview`}
        className="max-h-60 overflow-auto rounded-lg border border-border bg-background p-3 font-mono text-xs break-words whitespace-pre-wrap"
      >
        {preview.text}
      </pre>
      {preview.truncated ? <p className="text-xs text-muted-foreground">{FLOW_COPY.previewCut}</p> : null}
    </div>
  );
}

function ActionBox({ action }: { action: StepAction }) {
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

function StepRow({ step }: { step: TestStepResult }) {
  const [showData, setShowData] = useState(false);
  const Icon = STATUS_ICON[step.status];
  const notReached = step.status === "not_reached";
  const isBranch = BRANCH_NODE_TYPES.has(shortNodeType(step.nodeType));
  const dataId = `test-step-${step.position}-data`;

  return (
    <li data-step-position={step.position} data-status={step.status} className={cn("flex flex-col gap-1", notReached && "text-muted-foreground")}>
      <p className="flex flex-wrap items-center gap-1.5 text-xs">
        <Icon
          aria-hidden="true"
          className={cn("size-3.5 shrink-0", step.status === "failed" ? "text-primary" : notReached ? "text-muted-foreground" : "text-foreground")}
        />
        <span>{STATUS_LABEL[step.status]}</span>
      </p>
      <p className="flex flex-wrap items-baseline gap-2 text-sm">
        <span className="font-medium break-words">{step.label}</span>
        <span className="font-mono text-xs text-muted-foreground">{shortNodeType(step.nodeType)}</span>
      </p>
      <p className="text-xs text-muted-foreground">{stepItemsText(step.itemsIn, step.itemsOut)}</p>
      {isBranch || step.branchesTaken.length > 0 ? (
        <p className="text-xs text-muted-foreground">{stepTookText(step.branchesTaken)}</p>
      ) : null}

      {step.action !== null ? <ActionBox action={step.action} /> : null}

      {step.problems.map((problem, index) => {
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

      {notReached ? null : (
        <>
          <button
            type="button"
            aria-expanded={showData}
            aria-controls={dataId}
            onClick={() => setShowData((current) => !current)}
            className="w-fit text-xs text-primary underline-offset-4 hover:underline"
          >
            {showData ? FLOW_COPY.hideData : FLOW_COPY.showData}
          </button>
          <div id={dataId} hidden={!showData} className="flex flex-col gap-2">
            <div className="flex flex-col gap-1">
              <p className="text-xs font-medium text-muted-foreground">
                {previewHeadingText("Input", step.input?.itemCount ?? step.itemsIn)}
              </p>
              <Preview name="Input" preview={step.input} />
            </div>
            <div className="flex flex-col gap-1">
              <p className="text-xs font-medium text-muted-foreground">
                {previewHeadingText("Output", step.output?.itemCount ?? step.itemsOut)}
              </p>
              <Preview name="Output" preview={step.output} />
            </div>
          </div>
        </>
      )}
    </li>
  );
}

export function TestCaseCard({ testCase }: { testCase: TestCaseResult }) {
  // Failed cases start expanded, passed ones collapsed (design.md "Test tab").
  const [expanded, setExpanded] = useState(!testCase.passed);
  const [showInput, setShowInput] = useState(false);
  const bodyId = `test-case-${testCase.id}-body`;
  const StatusIcon = testCase.passed ? CircleCheckIcon : XCircleIcon;
  const steps = [...testCase.steps].sort((a, b) => a.position - b.position);

  return (
    <li className="rounded-xl border border-border bg-card" data-test-case={testCase.id}>
      <button
        type="button"
        aria-expanded={expanded}
        aria-controls={bodyId}
        onClick={() => setExpanded((current) => !current)}
        className="flex w-full items-center gap-2 p-4 text-left"
      >
        <StatusIcon
          aria-hidden="true"
          className={cn("size-4 shrink-0", testCase.passed ? "text-foreground" : "text-primary")}
        />
        <span className="text-sm font-medium break-words">{testCase.name}</span>
        <span className="ml-auto flex items-center gap-1 text-xs">
          <span className={testCase.passed ? "text-muted-foreground" : "text-primary"}>
            {testCase.passed ? FLOW_COPY.casePassed : FLOW_COPY.caseProblems}
          </span>
          {testCase.stopped ? <span className="text-muted-foreground">{FLOW_COPY.caseStopped}</span> : null}
        </span>
        <ChevronDownIcon
          aria-hidden="true"
          className={cn("size-4 shrink-0 text-muted-foreground transition-transform", expanded && "rotate-180")}
        />
      </button>

      <div id={bodyId} hidden={!expanded} className="flex flex-col gap-4 border-t border-border p-4">
        <div className="flex flex-col gap-1">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <p className="text-xs font-medium text-muted-foreground">{FLOW_COPY.sampleInputLabel}</p>
            <button
              type="button"
              aria-expanded={showInput}
              aria-controls={`${bodyId}-input`}
              onClick={() => setShowInput((current) => !current)}
              className="text-xs text-primary underline-offset-4 hover:underline"
            >
              {showInput ? FLOW_COPY.hideSampleInput : FLOW_COPY.showSampleInput}
            </button>
          </div>
          <div id={`${bodyId}-input`} hidden={!showInput}>
            <Preview name="Sample input" preview={testCase.trigger} />
          </div>
        </div>

        <ol className="flex flex-col gap-4">
          {steps.map((step) => (
            <StepRow key={step.nodeKey} step={step} />
          ))}
        </ol>
      </div>
    </li>
  );
}
