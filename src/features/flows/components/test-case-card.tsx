"use client";

import { ChevronDownIcon, CircleCheckIcon, XCircleIcon } from "lucide-react";
import { useState } from "react";

import {
  ActionBox,
  BRANCH_NODE_TYPES,
  Preview,
  ProblemList,
  STEP_STATUS_ICON,
  STEP_STATUS_LABEL,
  stepStatusIconClass,
} from "@/features/flows/components/step-details";
import { FLOW_COPY, previewHeadingText, stepItemsText, stepTookText } from "@/features/flows/copy";
import { shortNodeType } from "@/features/flows/node-type";
import type { TestCaseResult, TestStepResult } from "@/schemas/test-run";
import { cn } from "@/lib/utils";

/**
 * One test case on the flow page's Test tab (docs/design.md "Test tab",
 * Phase 4). Every server string is rendered as plain text; the status icons are
 * decorative and always carry a word. `Preview`, `ActionBox`, and the problems
 * list live in `step-details.tsx` (shared with the replay side panel).
 */

function StepRow({ caseId, step }: { caseId: string; step: TestStepResult }) {
  const [showData, setShowData] = useState(false);
  const Icon = STEP_STATUS_ICON[step.status];
  const notReached = step.status === "not_reached";
  const isBranch = BRANCH_NODE_TYPES.has(shortNodeType(step.nodeType));
  // Unique across cases: every case has steps 1, 2, … (R4-5).
  const dataId = `test-case-${caseId}-step-${step.position}-data`;

  return (
    <li data-step-position={step.position} data-status={step.status} className={cn("flex flex-col gap-1", notReached && "text-muted-foreground")}>
      <p className="flex flex-wrap items-center gap-1.5 text-xs">
        <Icon
          aria-hidden="true"
          className={cn("size-3.5 shrink-0", stepStatusIconClass(step.status))}
        />
        <span>{STEP_STATUS_LABEL[step.status]}</span>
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

      <ProblemList problems={step.problems} />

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
            <StepRow key={step.nodeKey} caseId={testCase.id} step={step} />
          ))}
        </ol>
      </div>
    </li>
  );
}
