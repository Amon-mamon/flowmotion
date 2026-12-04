"use client";

import { CircleAlertIcon, CircleCheckIcon, CircleDashedIcon } from "lucide-react";
import { useState } from "react";

import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { ApiError } from "@/features/api/client";
import { SERVICE_LABEL } from "@/features/automation/services";
import { LevelBadge } from "@/features/flows/components/level-badge";
import { TestCaseCard } from "@/features/flows/components/test-case-card";
import { TestReplay } from "@/features/flows/components/test-replay";
import {
  FLOW_COPY,
  branchRowLabel,
  branchTestedInText,
  branchesCountText,
  testMetaText,
} from "@/features/flows/copy";
import { useRunTest, useTestRun } from "@/features/flows/queries";
import type { FlowDetail } from "@/features/flows/schemas";
import { coverageLine, testResultLine } from "@/features/flows/test-run-format";
import { formatRelativeDate } from "@/features/integrations/model";
import type { BranchCoverage, TestRun } from "@/schemas/test-run";
import { cn } from "@/lib/utils";

/**
 * The flow page's Test tab (docs/design.md "Test tab", Phase 4, D-106/D-108).
 * It loads `GET /api/flows/:id/test` the first time the tab is shown and runs
 * the test on mock data on request. Every server string is plain text.
 * Phase 4b: the panel is full width; the summary, Branches, and Test cases keep
 * the 768 px column and the replay section between them uses the full width.
 * After "Run test" succeeds the new run's replay starts from step 1.
 */

function ResultLine({ run }: { run: TestRun | null }) {
  const text = testResultLine(run);
  if (run === null) return <p className="text-sm">{text}</p>;
  const problem = run.error !== null || !run.passed;
  const Icon = problem ? CircleAlertIcon : CircleCheckIcon;
  return (
    <p className={cn("flex items-start gap-2 text-sm", problem ? "text-primary" : "text-foreground")}>
      <Icon aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span className="break-words">{text}</span>
    </p>
  );
}

function NotChecked({ run }: { run: TestRun }) {
  const { credentials, placeholders } = run.expectedSetup;
  if (credentials.length === 0 && placeholders.length === 0) return null;
  return (
    <div className="flex flex-col gap-2" data-test-section="not-checked">
      <p className="text-xs font-medium text-muted-foreground">{FLOW_COPY.notCheckedLabel}</p>
      <p className="text-sm">{FLOW_COPY.notCheckedBody}</p>
      <ul className="flex flex-wrap gap-2">
        {credentials.map((credential) => (
          <li key={`credential:${credential}`} className="rounded-md border border-border px-2 py-0.5 text-xs">
            {SERVICE_LABEL[credential]}
          </li>
        ))}
        {placeholders.map((placeholder) => (
          <li
            key={`placeholder:${placeholder}`}
            className="rounded-md border border-border px-2 py-0.5 font-mono text-xs break-all"
          >
            {placeholder}
          </li>
        ))}
      </ul>
    </div>
  );
}

function BranchRow({ branch, caseNames }: { branch: BranchCoverage; caseNames: ReadonlyMap<string, string> }) {
  const testedIn = branch.coveredBy.map((caseId) => caseNames.get(caseId)).filter((name) => name !== undefined);
  return (
    <li data-branch={`${branch.nodeKey}:${branch.output}`} data-covered={branch.covered ? "true" : "false"}>
      <div className="flex items-start gap-2">
        {branch.covered ? (
          <CircleCheckIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-foreground" />
        ) : (
          <CircleDashedIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
        )}
        <div className="flex min-w-0 flex-col gap-0.5">
          <p className="text-sm break-words">{branchRowLabel(branch.label, branch.outputLabel)}</p>
          <p className="text-xs text-muted-foreground break-words">
            {branch.covered ? branchTestedInText(testedIn) : FLOW_COPY.branchNotTested}
          </p>
          {branch.note !== null ? <p className="text-xs text-muted-foreground break-words">{branch.note}</p> : null}
        </div>
      </div>
    </li>
  );
}

function Branches({ run }: { run: TestRun }) {
  if (run.branches.length === 0) return null;
  const caseNames = new Map(run.cases.map((testCase) => [testCase.id, testCase.name]));
  return (
    <section className="w-full max-w-3xl rounded-xl border border-border bg-card p-6" data-test-section="branches">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h3 className="text-base font-medium">{FLOW_COPY.branchesHeading}</h3>
        <span className="text-xs text-muted-foreground tabular-nums">
          {branchesCountText(run.coverage.covered, run.coverage.total)}
        </span>
      </div>
      <ul className="mt-3 flex flex-col gap-3">
        {run.branches.map((branch) => (
          <BranchRow key={`${branch.nodeKey}:${branch.output}`} branch={branch} caseNames={caseNames} />
        ))}
      </ul>
    </section>
  );
}

function runErrorText(error: unknown): string {
  if (error instanceof ApiError) {
    if (error.code === "RATE_LIMITED") return FLOW_COPY.rateLimited;
    if (error.code === "VALIDATION_ERROR") return error.message || FLOW_COPY.testRunFailed;
  }
  return FLOW_COPY.testRunFailed;
}

export function TestPanel({ flow }: { flow: FlowDetail }) {
  // R4-6: the test run exists only for ready flows (FlowView mounts this panel
  // only then); never fetch it for a generating or failed flow.
  const test = useTestRun(flow.id, flow.status === "ready");
  const runTest = useRunTest(flow.id);
  const run = test.data?.testRun ?? null;
  const coverage = run === null ? null : coverageLine(run.coverage);
  // R4b-1: the run shown when the user clicked "Run test" (`{ from }`), or null
  // before any click. A different run appearing after the click is the one the
  // click made: `onSuccess` puts it in the cache while the mutation is still
  // pending (it then awaits the flow and list refetches), so this must not wait
  // for `isSuccess`. TestReplay reads `autoplay` once, when it mounts.
  const [clickedFrom, setClickedFrom] = useState<{ from: string | null } | null>(null);
  const autoplay =
    run !== null &&
    clickedFrom !== null &&
    run.id !== clickedFrom.from &&
    (runTest.isPending || (runTest.isSuccess && runTest.data.testRun?.id === run.id));

  return (
    <div className="flex flex-col gap-4" data-test-panel>
      <section className="w-full max-w-3xl rounded-xl border border-border bg-card p-6" data-test-section="summary">
        <div className="flex flex-col gap-3">
          <h2 className="text-lg font-semibold">{FLOW_COPY.testHeading}</h2>
          <p className="text-sm text-muted-foreground break-words">{FLOW_COPY.testBody}</p>
          <Button
            type="button"
            className="w-fit"
            disabled={runTest.isPending}
            onClick={() => {
              setClickedFrom({ from: run?.id ?? null });
              runTest.mutate();
            }}
          >
            {runTest.isPending ? FLOW_COPY.runTestPending : run !== null ? FLOW_COPY.runTestAgain : FLOW_COPY.runTest}
          </Button>
          {runTest.isError ? (
            <p role="alert" data-notice="test-run-error" className="text-sm text-primary">
              {runErrorText(runTest.error)}
            </p>
          ) : null}
          {test.isPending || test.isError ? null : <ResultLine run={run} />}
          {coverage !== null ? <p className="text-xs text-muted-foreground">{coverage}</p> : null}
          {run !== null && run.level === "simulated" ? (
            <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-2">
              <LevelBadge level="simulated" />
              <p className="text-sm break-words">{FLOW_COPY.simulatedSentence}</p>
            </div>
          ) : null}
          {run !== null ? (
            <p className="text-xs text-muted-foreground" data-testid="test-meta">
              {testMetaText(formatRelativeDate(run.createdAt), run.source)}
            </p>
          ) : null}
          {run !== null ? <NotChecked run={run} /> : null}
        </div>
      </section>

      {test.isError ? (
        <div
          className="flex w-full max-w-3xl flex-col items-start gap-2 rounded-xl border border-border bg-card p-6 text-sm"
          data-notice="test-load-error"
        >
          <p>{FLOW_COPY.testLoadFailed}</p>
          <Button type="button" variant="outline" size="sm" onClick={() => void test.refetch()}>
            {FLOW_COPY.tryAgain}
          </Button>
        </div>
      ) : test.isPending ? (
        <div role="status" aria-busy="true" aria-label="Loading test result" className="flex w-full max-w-3xl flex-col gap-3">
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
          <Skeleton className="h-24 w-full rounded-xl" />
        </div>
      ) : run === null ? null : (
        <>
          {run.cases.length > 0 ? <TestReplay key={run.id} flow={flow} run={run} autoplay={autoplay} /> : null}
          <Branches run={run} />
          {run.cases.length > 0 ? (
            <section className="flex w-full max-w-3xl flex-col gap-3" data-test-section="cases">
              <h3 className="text-base font-medium">{FLOW_COPY.testCasesHeading}</h3>
              <ol className="flex flex-col gap-3">
                {run.cases.map((testCase) => (
                  <TestCaseCard key={testCase.id} testCase={testCase} />
                ))}
              </ol>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
