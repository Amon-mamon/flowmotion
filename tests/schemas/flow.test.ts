// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  flowDetailSchema,
  flowExplanationSchema,
  flowNeedSchema,
  flowSizeInfoSchema,
  flowStepExplanationSchema,
  flowsResponseSchema,
  flowSummarySchema,
  generateBodySchema,
  generateResponseSchema,
  isJsonValue,
  jsonValueSchema,
  setupChecklistSchema,
  type FlowDetail,
} from "@/schemas/flow";

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

const detail: FlowDetail = {
  platform: "n8n",
  id: ID(1),
  recommendationId: ID(2),
  analysisId: ID(3),
  projectId: ID(4),
  repoFullName: "acme/shop",
  name: "Order alerts",
  description: "Alerts the team.",
  status: "ready",
  errorCode: null,
  n8nVersion: "2.49.5",
  catalogVersion: "2.49.5+fm1",
  importVerified: false,
  nodes: [
    {
      key: "start",
      label: "Start",
      nodeType: "n8n-nodes-base.webhook",
      tier: 1,
      isTrigger: true,
      params: { path: "x", method: "POST", respond: "immediately" },
      credential: null,
      sourceFiles: ["src/app/api/orders/route.ts"],
      notes: null,
      position: { x: 250, y: 300 },
      inputs: 0,
      outputs: 1,
      outputLabels: [""],
    },
  ],
  edges: [{ id: "start:0->next:0", from: "start", to: "next", output: 0, input: 0 }],
  checklist: { credentials: [{ name: "Slack", usedBy: ["Notify"] }], placeholders: [], warnings: ["Review."] },
  latestTestRun: null,
  createdAt: "2026-11-25T10:00:00+00:00",
  category: "notifications",
  size: { level: "quick", steps: 2, services: 1, branchPoints: 0 },
  explanation: {
    summary: "When a webhook is called, this flow posts a message to Slack.",
    trigger: { nodeKey: "start", title: "Start", text: "Starts when your app calls the webhook." },
    steps: [{ position: 1, nodeKey: "next", title: "Notify", text: "Posts a message to YOUR_SLACK_CHANNEL." }],
    effects: {
      readsData: [],
      sendsMessages: ["Slack: YOUR_SLACK_CHANNEL"],
      writesData: [],
      callsExternal: [],
      repliesToCaller: [],
      publicTrigger: true,
    },
    needs: [{ kind: "credential", label: "Slack", detail: "A Slack account connected in n8n." }],
  },
  readiness: null,
  setupGuide: null,
};

describe("flow DTO schemas (contract section 6)", () => {
  it("FlowDetail: ready, generating and failed shapes", () => {
    expect(flowDetailSchema.safeParse(detail).success).toBe(true);
    expect(
      flowDetailSchema.safeParse({ ...detail, status: "generating", nodes: [], edges: [], checklist: null, n8nVersion: null, catalogVersion: null, description: null, size: null, explanation: null })
        .success,
    ).toBe(true);
    expect(flowDetailSchema.safeParse({ ...detail, status: "failed", errorCode: "GENERATION_EXHAUSTED", nodes: [], edges: [], checklist: null }).success).toBe(true);
    expect(flowDetailSchema.safeParse({ ...detail, status: "done" }).success).toBe(false);
    expect(flowDetailSchema.safeParse({ ...detail, errorCode: "NOPE" }).success).toBe(false);
    expect(flowDetailSchema.safeParse({ ...detail, nodes: [{ ...detail.nodes[0], tier: 3 }] }).success).toBe(false);
    // Phase 4: the Phase 3 summary shape alone no longer parses.
    expect(
      flowDetailSchema.safeParse({ ...detail, latestTestRun: { id: ID(5), level: "valid", passed: true, createdAt: detail.createdAt } }).success,
    ).toBe(false);
    expect(
      flowDetailSchema.safeParse({
        ...detail,
        latestTestRun: {
          id: ID(5),
          level: "valid",
          passed: true,
          createdAt: detail.createdAt,
          source: "generation",
          error: null,
          caseCount: 2,
          failedCaseCount: 0,
          coverage: { covered: 1, total: 2 },
          problemCount: 0,
          warningCount: 0,
        },
      }).success,
    ).toBe(true);
  });

  it("FlowSummary and the list response", () => {
    const summary = {
      id: ID(1),
      recommendationId: ID(2),
      analysisId: ID(3),
      projectId: ID(4),
      repoFullName: "acme/shop",
      name: "Order alerts",
      status: "failed",
      errorCode: "AI_UNAVAILABLE",
      createdAt: detail.createdAt,
      category: "other",
      size: null,
      testLevel: null,
      testPassed: null,
      platform: "n8n",
    };
    expect(flowSummarySchema.safeParse(summary).success).toBe(true);
    // Phase 5a (D-129): platform is required and one of PLATFORM_IDS.
    expect(flowSummarySchema.safeParse({ ...summary, platform: "make" }).success).toBe(true);
    expect(flowSummarySchema.safeParse({ ...summary, platform: undefined }).success).toBe(false);
    expect(flowSummarySchema.safeParse({ ...summary, platform: "x" }).success).toBe(false);
    expect(flowSummarySchema.safeParse({ ...summary, status: "ready", testLevel: "simulated", testPassed: true }).success).toBe(true);
    expect(flowSummarySchema.safeParse({ ...summary, testLevel: "live" }).success).toBe(false);
    expect(flowSummarySchema.safeParse({ ...summary, testLevel: undefined }).success).toBe(false);
    expect(flowSummarySchema.safeParse({ ...summary, testPassed: undefined }).success).toBe(false);
    expect(flowsResponseSchema.safeParse({ flows: [summary] }).success).toBe(true);
    expect(flowsResponseSchema.safeParse({ flows: [{ ...summary, id: "1" }] }).success).toBe(false);
    expect(flowSummarySchema.safeParse({ ...summary, status: "ready", size: "advanced" }).success).toBe(true);
    expect(flowSummarySchema.safeParse({ ...summary, category: "billing" }).success).toBe(false);
    expect(flowSummarySchema.safeParse({ ...summary, size: "huge" }).success).toBe(false);
    expect(flowSummarySchema.safeParse({ ...summary, category: undefined }).success).toBe(false);
  });

  it("Phase 3c: FlowDetail category, size and explanation", () => {
    expect(flowDetailSchema.safeParse({ ...detail, category: "nope" }).success).toBe(false);
    expect(flowDetailSchema.safeParse({ ...detail, explanation: undefined }).success).toBe(false);
    expect(flowDetailSchema.safeParse({ ...detail, size: { ...detail.size, level: "huge" } }).success).toBe(false);
  });

  it("Phase 3c: FlowSizeInfo bounds", () => {
    const size = { level: "standard", steps: 4, services: 2, branchPoints: 1 };
    expect(flowSizeInfoSchema.safeParse(size).success).toBe(true);
    expect(flowSizeInfoSchema.safeParse({ ...size, steps: 0 }).success).toBe(false);
    expect(flowSizeInfoSchema.safeParse({ ...size, steps: 41 }).success).toBe(false);
    expect(flowSizeInfoSchema.safeParse({ ...size, services: -1 }).success).toBe(false);
    expect(flowSizeInfoSchema.safeParse({ ...size, branchPoints: 1.5 }).success).toBe(false);
  });

  it("Phase 3c: FlowExplanation caps", () => {
    const explanation = detail.explanation;
    if (explanation === null) throw new Error("fixture");
    expect(flowExplanationSchema.safeParse(explanation).success).toBe(true);
    expect(flowExplanationSchema.safeParse({ ...explanation, summary: "x".repeat(1001) }).success).toBe(false);
    const step = explanation.steps[0];
    expect(flowStepExplanationSchema.safeParse({ ...step, position: 0 }).success).toBe(false);
    expect(flowStepExplanationSchema.safeParse({ ...step, text: "x".repeat(1001) }).success).toBe(false);
    expect(flowExplanationSchema.safeParse({ ...explanation, steps: Array.from({ length: 40 }, () => step) }).success).toBe(false);
    expect(
      flowExplanationSchema.safeParse({ ...explanation, effects: { ...explanation.effects, writesData: ["x".repeat(201)] } }).success,
    ).toBe(false);
    expect(
      flowExplanationSchema.safeParse({ ...explanation, effects: { ...explanation.effects, callsExternal: Array.from({ length: 41 }, () => "a") } })
        .success,
    ).toBe(false);
    const need = { kind: "placeholder", label: "YOUR_SLACK_CHANNEL", detail: "The channel to post to." };
    expect(flowNeedSchema.safeParse(need).success).toBe(true);
    expect(flowNeedSchema.safeParse({ ...need, kind: "secret" }).success).toBe(false);
    expect(flowExplanationSchema.safeParse({ ...explanation, needs: Array.from({ length: 81 }, () => need) }).success).toBe(false);
  });

  it("GenerateBody: 1..8 unique uuids, optional allowStale, required platform (Phase 5a)", () => {
    const p = { platform: "n8n" } as const;
    expect(generateBodySchema.safeParse({ ...p, recommendationIds: [ID(1)] }).success).toBe(true);
    expect(generateBodySchema.safeParse({ ...p, recommendationIds: [ID(1), ID(2)], allowStale: true }).success).toBe(true);
    expect(generateBodySchema.safeParse({ ...p, recommendationIds: [] }).success).toBe(false);
    expect(generateBodySchema.safeParse({ ...p, recommendationIds: [ID(1), ID(1)] }).success).toBe(false);
    expect(generateBodySchema.safeParse({ ...p, recommendationIds: Array.from({ length: 9 }, (_, i) => ID(i)) }).success).toBe(false);
    expect(generateBodySchema.safeParse({ ...p, recommendationIds: ["nope"] }).success).toBe(false);
    expect(generateBodySchema.safeParse({ ...p, recommendationIds: [ID(1)], allowStale: "yes" }).success).toBe(false);
    // Phase 5a (D-129): platform is required and one of PLATFORM_IDS (liveness is a route check).
    expect(generateBodySchema.safeParse({ recommendationIds: [ID(1)] }).success).toBe(false);
    expect(generateBodySchema.safeParse({ recommendationIds: [ID(1)], platform: "x" }).success).toBe(false);
    expect(generateBodySchema.safeParse({ recommendationIds: [ID(1)], platform: "zapier" }).success).toBe(true);
    expect(generateResponseSchema.safeParse({ flowIds: [ID(1)] }).success).toBe(true);
  });

  it("SetupChecklist", () => {
    expect(setupChecklistSchema.safeParse({ credentials: [], placeholders: [], warnings: [] }).success).toBe(true);
    expect(setupChecklistSchema.safeParse({ credentials: [], placeholders: [] }).success).toBe(false);
  });

  it("JsonValue: plain JSON only, bounded depth", () => {
    for (const value of [null, "a", 1, true, [1, "a", null], { a: { b: [1] } }]) {
      expect(jsonValueSchema.safeParse(value).success).toBe(true);
    }
    for (const value of [undefined, Number.NaN, new Date(0), () => 1, { a: undefined }, new Map(), BigInt(10)]) {
      expect(jsonValueSchema.safeParse(value).success).toBe(false);
    }
    let deep: unknown = 1;
    for (let index = 0; index < 32; index += 1) deep = { deep };
    expect(isJsonValue(deep)).toBe(true);
    expect(isJsonValue({ deep })).toBe(false);
  });
});

describe("flowNodeViewSchema caps (S4b-1)", () => {
  it("rejects more than 16 inputs, outputs or output labels", async () => {
    const { flowNodeViewSchema } = await import("@/schemas/flow");
    const shape = flowNodeViewSchema.shape;
    expect(shape.inputs.safeParse(16).success).toBe(true);
    expect(shape.inputs.safeParse(17).success).toBe(false);
    expect(shape.outputs.safeParse(17).success).toBe(false);
    expect(shape.outputLabels.safeParse(Array.from({ length: 17 }, () => "")).success).toBe(false);
  });
});
