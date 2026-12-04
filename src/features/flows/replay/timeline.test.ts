import { describe, expect, it } from "vitest";

import {
  bugFlow,
  bugRun,
  replayIfFlow,
  replayIfRun,
  replayLoopFlow,
  replayLoopRun,
  replayMergeFlow,
  replayMergeRun,
  replayStopFlow,
  replayStopRun,
  replaySwitchFlow,
  replaySwitchRun,
} from "@/features/flows/fixtures";
import type { TestCaseResult } from "@/schemas/test-run";

import { buildReplayTimeline } from "./timeline";

const caseOf = (run: { cases: readonly TestCaseResult[] }, index = 0): TestCaseResult => {
  const testCase = run.cases[index];
  if (testCase === undefined) throw new Error("missing case");
  return testCase;
};

const id = (from: string, output: number, to: string, input = 0) => `${from}:${output}->${to}:${input}`;

describe("buildReplayTimeline", () => {
  it("makes one beat per reached step in position order, skipping not_reached", () => {
    const timeline = buildReplayTimeline(replayIfFlow, caseOf(replayIfRun, 0));
    expect(timeline.beats.map((beat) => beat.nodeKey)).toEqual(["order_webhook", "is_paid", "send_receipt"]);
    expect(timeline.beats.map((beat) => beat.index)).toEqual([0, 1, 2]);
  });

  it("sorts beats by position even when steps arrive out of order", () => {
    const testCase = caseOf(replayIfRun, 1);
    const shuffled = { ...testCase, steps: [...testCase.steps].reverse() };
    const timeline = buildReplayTimeline(replayIfFlow, shuffled);
    expect(timeline.beats.map((beat) => beat.nodeKey)).toEqual(["order_webhook", "is_paid", "reply_unpaid", "log_unpaid"]);
  });

  it("if true case: true edge taken, false edge dimmed, the false side fades at the if's beat", () => {
    const timeline = buildReplayTimeline(replayIfFlow, caseOf(replayIfRun, 0));
    const ifBeat = timeline.beats[1];
    expect(ifBeat?.outputsTaken).toEqual([0]);
    expect(ifBeat?.takenEdgeIds).toEqual([id("is_paid", 0, "send_receipt")]);
    expect(ifBeat?.dimmedEdgeIds).toEqual([id("is_paid", 1, "reply_unpaid"), id("reply_unpaid", 0, "log_unpaid")]);
    expect(ifBeat?.fadedNodeKeys).toEqual(["reply_unpaid", "log_unpaid"]);
    expect(timeline.nodeFadesAt.get("reply_unpaid")).toBe(1);
    expect(timeline.nodeFadesAt.get("log_unpaid")).toBe(1);
    expect(timeline.edgeTakenAt.get(id("order_webhook", 0, "is_paid"))).toBe(0);
    // The last step has no outgoing edge.
    expect(timeline.beats[2]?.takenEdgeIds).toEqual([]);
  });

  it("if false case: the true side fades at the if's beat", () => {
    const timeline = buildReplayTimeline(replayIfFlow, caseOf(replayIfRun, 1));
    expect(timeline.beats[1]?.outputsTaken).toEqual([1]);
    expect(timeline.edgeDimmedAt.get(id("is_paid", 0, "send_receipt"))).toBe(1);
    expect(timeline.nodeFadesAt.get("send_receipt")).toBe(1);
    expect(timeline.edgeTakenAt.get(id("is_paid", 1, "reply_unpaid"))).toBe(1);
    expect(timeline.edgeTakenAt.get(id("reply_unpaid", 0, "log_unpaid"))).toBe(2);
  });

  it("a 1-output node with itemsOut 0 dims its edge and its target fades at its beat", () => {
    const base = caseOf(replayIfRun, 1);
    const testCase: TestCaseResult = {
      ...base,
      steps: base.steps.map((step) => {
        if (step.nodeKey === "reply_unpaid") return { ...step, itemsOut: 0 };
        if (step.nodeKey === "log_unpaid") {
          return { ...step, status: "not_reached", itemsIn: 0, itemsOut: 0, input: null, output: null };
        }
        return step;
      }),
    };
    const timeline = buildReplayTimeline(replayIfFlow, testCase);
    expect(timeline.beats[2]?.outputsTaken).toEqual([]);
    expect(timeline.edgeDimmedAt.get(id("reply_unpaid", 0, "log_unpaid"))).toBe(2);
    expect(timeline.nodeFadesAt.get("log_unpaid")).toBe(2);
    expect(timeline.edgeTakenAt.has(id("reply_unpaid", 0, "log_unpaid"))).toBe(false);
  });

  it("BUG-1 run: failed if still passes its items on, unreached steps fade at its beat", () => {
    const timeline = buildReplayTimeline(bugFlow, caseOf(bugRun));
    expect(timeline.beats.map((beat) => beat.step.status)).toEqual(["passed", "failed"]);
    expect(timeline.edgeDimmedAt.get(id("check_reservation", 0, "set_name"))).toBe(1);
    expect(timeline.nodeFadesAt.get("set_name")).toBe(1);
    expect(timeline.nodeFadesAt.get("email_guest")).toBe(1);
  });

  it("ambiguous switch label: outputs unknown, an edge is taken exactly when its target ran", () => {
    const timeline = buildReplayTimeline(replaySwitchFlow, caseOf(replaySwitchRun));
    const route = timeline.beats[1];
    expect(route?.outputsTaken).toBe("unknown");
    expect(route?.takenEdgeIds).toEqual([id("route", 1, "mark_case")]);
    expect(route?.dimmedEdgeIds).toEqual([id("route", 0, "mark_paid"), id("route", 2, "mark_other")]);
    expect(route?.fadedNodeKeys).toEqual(["mark_paid", "mark_other"]);
  });

  it("a label that occurs twice in different types (cases \"1\" and 1) is unknown too", () => {
    const flow = {
      ...replaySwitchFlow,
      nodes: replaySwitchFlow.nodes.map((node) =>
        node.key === "route" ? { ...node, outputLabels: ["1", "1", "fallback"] } : node,
      ),
    };
    const base = caseOf(replaySwitchRun);
    const testCase: TestCaseResult = {
      ...base,
      steps: base.steps.map((step) => (step.nodeKey === "route" ? { ...step, branchesTaken: ["1"] } : step)),
    };
    expect(buildReplayTimeline(flow, testCase).beats[1]?.outputsTaken).toBe("unknown");
  });

  it("a label missing from outputLabels makes the outputs unknown", () => {
    const base = caseOf(replaySwitchRun);
    const testCase: TestCaseResult = {
      ...base,
      steps: base.steps.map((step) => (step.nodeKey === "route" ? { ...step, branchesTaken: ["refunded"] } : step)),
    };
    expect(buildReplayTimeline(replaySwitchFlow, testCase).beats[1]?.outputsTaken).toBe("unknown");
  });

  it("merge with one branch not taken: the merge runs, the untaken branch's edge into it dims", () => {
    const timeline = buildReplayTimeline(replayMergeFlow, caseOf(replayMergeRun));
    expect(timeline.beats.map((beat) => beat.nodeKey)).toEqual(["order_webhook", "is_paid", "tag_paid", "join", "reply"]);
    expect(timeline.nodeFadesAt.get("tag_unpaid")).toBe(1);
    expect(timeline.edgeDimmedAt.get(id("tag_unpaid", 0, "join", 1))).toBe(1);
    expect(timeline.edgeTakenAt.get(id("tag_paid", 0, "join"))).toBe(2);
    expect(timeline.nodeFadesAt.has("join")).toBe(false);
  });

  it("a loop step is one beat, and the edge back into the loop is taken at the body's beat", () => {
    const timeline = buildReplayTimeline(replayLoopFlow, caseOf(replayLoopRun));
    expect(timeline.beats.map((beat) => beat.nodeKey)).toEqual(["every_hour", "batches", "save_row", "finish"]);
    expect(timeline.beats[1]?.outputsTaken).toEqual([0, 1]);
    expect(timeline.beats[1]?.takenEdgeIds).toEqual([id("batches", 0, "finish"), id("batches", 1, "save_row")]);
    expect(timeline.edgeTakenAt.get(id("save_row", 0, "batches"))).toBe(2);
  });

  it("a case stopped by stopAndError: the stop step is a beat, the other branch fades", () => {
    const timeline = buildReplayTimeline(replayStopFlow, caseOf(replayStopRun));
    expect(timeline.beats.map((beat) => [beat.nodeKey, beat.step.status])).toEqual([
      ["order_webhook", "passed"],
      ["is_unpaid", "passed"],
      ["reject", "stopped"],
    ]);
    expect(timeline.nodeFadesAt.get("reply")).toBe(1);
  });

  it("ignores steps whose nodeKey is not on the canvas", () => {
    const base = caseOf(replayIfRun, 0);
    const ghost = { ...base.steps[2]!, nodeKey: "ghost", position: 3 };
    const testCase: TestCaseResult = { ...base, steps: [...base.steps, ghost] };
    const timeline = buildReplayTimeline(replayIfFlow, testCase);
    expect(timeline.beats.map((beat) => beat.nodeKey)).not.toContain("ghost");
    expect(timeline.stepOf.has("ghost")).toBe(false);
  });

  it("undecided not_reached nodes and edges fade / dim at the end", () => {
    // An unreached node whose only incoming edge comes from a node with no step.
    const flow = {
      ...replayIfFlow,
      nodes: replayIfFlow.nodes,
      edges: [...replayIfFlow.edges.filter((edge) => edge.to !== "reply_unpaid"), {
        id: id("orphan", 0, "reply_unpaid"),
        from: "orphan",
        to: "reply_unpaid",
        output: 0,
        input: 0,
      }],
    };
    const timeline = buildReplayTimeline(flow, caseOf(replayIfRun, 0));
    expect(timeline.nodeFadesAt.get("reply_unpaid")).toBe("end");
    expect(timeline.edgeDimmedAt.get(id("orphan", 0, "reply_unpaid"))).toBe("end");
  });

  it("is deterministic", () => {
    const a = buildReplayTimeline(replayMergeFlow, caseOf(replayMergeRun));
    const b = buildReplayTimeline(replayMergeFlow, caseOf(replayMergeRun));
    expect(a).toEqual(b);
    expect(a).not.toBe(b);
  });
});
