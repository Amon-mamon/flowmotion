"use client";

import { PauseIcon, PlayIcon, RotateCcwIcon, StepForwardIcon } from "lucide-react";
import { useCallback, useId, useMemo, useState } from "react";

import { Button } from "@/components/ui/button";
import { FlowCanvas, type FlowCanvasReplay } from "@/features/flows/components/flow-canvas";
import { ReplayStepPanel, caseSummaryText } from "@/features/flows/components/replay-step-panel";
import { STEP_STATUS_LABEL } from "@/features/flows/components/step-details";
import {
  FLOW_COPY,
  replayCaseOptionText,
  replayFinishedAnnouncement,
  replayProgressText,
  replayStepAnnouncement,
} from "@/features/flows/copy";
import {
  edgeVisual,
  nodeVisual,
  phaseDuration,
  type EdgeVisual,
  type NodeReplayVisual,
  type ReplaySpeed,
  type ReplayState,
} from "@/features/flows/replay/machine";
import { buildReplayTimeline, type ReplayTimeline } from "@/features/flows/replay/timeline";
import { useReplay } from "@/features/flows/replay/use-replay";
import type { FlowDetail } from "@/features/flows/schemas";
import { canvasStyleFor } from "@/features/platforms/platforms";
import type { TestCaseResult, TestRun } from "@/schemas/test-run";
import { cn } from "@/lib/utils";

/**
 * "Replay of the test run" (design.md "Test replay", contract section 11
 * "Phase 4b" R6): a paced replay of the stored run on the n8n-style canvas.
 * Nothing runs here; the beats come from the stored `TestRun`. Every server
 * string is plain text.
 */

/** Default case: the first failed case, else the first case. */
export function defaultCaseId(run: Pick<TestRun, "cases">): string | null {
  return (run.cases.find((testCase) => !testCase.passed) ?? run.cases[0])?.id ?? null;
}

/** Live region text: each settled step, then the end summary; nothing while a step runs or before any replay. */
function announcementText(
  timeline: ReplayTimeline,
  state: ReplayState,
  testCase: TestCaseResult,
  started: boolean,
): string {
  if (!started) return "";
  if (state.phase === "done") return replayFinishedAnnouncement(caseSummaryText(testCase, timeline));
  if (state.phase === "running") return "";
  const beat = timeline.beats[state.beat];
  if (beat === undefined) return "";
  return replayStepAnnouncement(
    state.beat + 1,
    timeline.beats.length,
    beat.step.label,
    STEP_STATUS_LABEL[beat.step.status],
  );
}

export function TestReplay({
  flow,
  run,
  autoplay = false,
}: {
  flow: Pick<FlowDetail, "nodes" | "edges" | "platform">;
  run: TestRun;
  /** Start playing from step 1 (after "Run test" succeeded). */
  autoplay?: boolean;
}) {
  const [caseId, setCaseId] = useState(() => defaultCaseId(run));
  const [autoplayCase, setAutoplayCase] = useState(autoplay);
  const headingId = useId();
  const selectId = useId();
  const testCase = run.cases.find((entry) => entry.id === caseId) ?? run.cases[0];

  // One timeline per case and flow shape: a new object resets the replay (useReplay).
  const { nodes, edges } = flow;
  const timeline = useMemo(
    () => (testCase === undefined ? null : buildReplayTimeline({ nodes, edges }, testCase)),
    [nodes, edges, testCase],
  );

  if (testCase === undefined || timeline === null) return null;
  return (
    <ReplaySection
      flow={flow}
      run={run}
      testCase={testCase}
      timeline={timeline}
      autoplay={autoplayCase}
      onCaseChange={(id) => {
        setCaseId(id);
        setAutoplayCase(false);
      }}
      headingId={headingId}
      selectId={selectId}
    />
  );
}

function ReplaySection({
  flow,
  run,
  testCase,
  timeline,
  autoplay,
  onCaseChange,
  headingId,
  selectId,
}: {
  flow: Pick<FlowDetail, "nodes" | "edges" | "platform">;
  run: TestRun;
  testCase: TestCaseResult;
  timeline: ReplayTimeline;
  autoplay: boolean;
  onCaseChange: (caseId: string) => void;
  headingId: string;
  selectId: string;
}) {
  const { state, dispatch, reducedMotion } = useReplay(timeline, { autoplay });
  const total = timeline.beats.length;
  const done = state.phase === "done";

  // The live region speaks once this case's replay has moved (not on load):
  // state adjusted during render, keyed by the timeline (one per case).
  const [startedFor, setStartedFor] = useState<ReplayTimeline | null>(null);
  const started = startedFor === timeline || !done;
  if (startedFor !== timeline && !done) setStartedFor(timeline);

  const nodeVisuals = useMemo(() => {
    const map = new Map<string, NodeReplayVisual>();
    for (const node of flow.nodes) map.set(node.key, nodeVisual(timeline, state, node.key));
    return map;
  }, [flow.nodes, timeline, state]);
  const edgeVisuals = useMemo(() => {
    const map = new Map<string, EdgeVisual>();
    for (const edge of flow.edges) map.set(edge.id, edgeVisual(timeline, state, edge.id));
    return map;
  }, [flow.edges, timeline, state]);
  // Counts each start of play (button, Replay, autoplay): the pulse dot restarts with the timer (R4b-2).
  const [play, setPlay] = useState({ playing: state.playing, run: 0 });
  if (play.playing !== state.playing) {
    setPlay({ playing: state.playing, run: state.playing ? play.run + 1 : play.run });
  }

  const onSelect = useCallback((nodeKey: string) => dispatch({ type: "select", nodeKey }), [dispatch]);
  const followKey = done || state.selectedKey !== null ? null : (timeline.beats[state.beat]?.nodeKey ?? null);
  const replay: FlowCanvasReplay = useMemo(
    () => ({
      nodeVisuals,
      edgeVisuals,
      pulseMs: phaseDuration("travel", state.speed) ?? 0,
      playing: state.playing,
      playRun: play.run,
      onSelect,
      followKey,
    }),
    [nodeVisuals, edgeVisuals, state.speed, state.playing, play.run, onSelect, followKey],
  );

  const progress = done ? FLOW_COPY.replayFinished : replayProgressText(state.beat + 1, total);
  const speeds: readonly ReplaySpeed[] = [1, 2];

  return (
    <section
      aria-labelledby={headingId}
      className="rounded-xl border border-border bg-card p-6"
      data-test-section="replay"
    >
      <div className="flex flex-col gap-1">
        <h3 id={headingId} className="text-base font-medium">
          {FLOW_COPY.replayHeading}
        </h3>
        <p className="text-sm text-muted-foreground">{FLOW_COPY.replayBody}</p>
        {reducedMotion ? (
          <p className="text-sm text-muted-foreground" data-notice="replay-reduced-motion">
            {FLOW_COPY.replayReducedMotion}
          </p>
        ) : null}
      </div>

      <div
        role="toolbar"
        aria-label={FLOW_COPY.replayControls}
        className="mt-4 flex flex-wrap items-center gap-2"
      >
        {run.cases.length >= 2 ? (
          <div className="flex items-center gap-2">
            <label htmlFor={selectId} className="text-sm text-muted-foreground">
              {FLOW_COPY.replayCaseLabel}
            </label>
            <select
              id={selectId}
              value={testCase.id}
              onChange={(event) => onCaseChange(event.target.value)}
              className="h-8 max-w-64 rounded-lg border border-border bg-background px-2 text-sm"
            >
              {run.cases.map((entry) => (
                <option key={entry.id} value={entry.id}>
                  {replayCaseOptionText(entry.name, entry.passed)}
                </option>
              ))}
            </select>
          </div>
        ) : null}
        {reducedMotion ? null : state.playing ? (
          <Button type="button" size="sm" onClick={() => dispatch({ type: "pause" })}>
            <PauseIcon aria-hidden="true" />
            {FLOW_COPY.replayPause}
          </Button>
        ) : (
          <Button type="button" size="sm" disabled={total === 0} onClick={() => dispatch({ type: "play" })}>
            <PlayIcon aria-hidden="true" />
            {FLOW_COPY.replayPlay}
          </Button>
        )}
        <Button type="button" size="sm" variant="outline" disabled={done} onClick={() => dispatch({ type: "next" })}>
          <StepForwardIcon aria-hidden="true" />
          {FLOW_COPY.replayNext}
        </Button>
        <Button type="button" size="sm" variant="outline" onClick={() => dispatch({ type: "restart" })}>
          <RotateCcwIcon aria-hidden="true" />
          {FLOW_COPY.replayRestart}
        </Button>
        {reducedMotion ? null : (
          <div role="group" aria-label={FLOW_COPY.replaySpeed} className="flex items-center gap-1">
            {speeds.map((speed) => (
              <button
                key={speed}
                type="button"
                aria-pressed={state.speed === speed}
                onClick={() => dispatch({ type: "speed", speed })}
                className={cn(
                  "h-7 rounded-md border px-2 text-xs tabular-nums",
                  state.speed === speed
                    ? "border-primary text-foreground"
                    : "border-border text-muted-foreground hover:bg-surface-2",
                )}
              >
                {speed === 1 ? FLOW_COPY.replaySpeed1 : FLOW_COPY.replaySpeed2}
              </button>
            ))}
          </div>
        )}
        <p className="ml-auto text-sm tabular-nums" data-testid="replay-progress">
          {progress}
        </p>
      </div>

      <div className="mt-4 grid items-start gap-4 xl:grid-cols-[minmax(0,1fr)_20rem]">
        <FlowCanvas flow={flow} replay={replay} style={canvasStyleFor(flow.platform)} />
        <ReplayStepPanel
          flow={flow}
          testCase={testCase}
          timeline={timeline}
          state={state}
          reducedMotion={reducedMotion}
          onSelectStep={onSelect}
        />
      </div>

      <p className="sr-only" aria-live="polite" data-testid="replay-live">
        {announcementText(timeline, state, testCase, started)}
      </p>
    </section>
  );
}
