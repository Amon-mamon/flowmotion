// @vitest-environment node
import { describe, expect, it } from "vitest";

import { compileFlow } from "@/lib/compiler";
import { explainFlow } from "@/lib/explain/flow";
import { capText, paramRefs, refList } from "@/lib/explain/text";
import { checkFlowSpec } from "@/lib/flowspec";
import { NODE_TYPE_PREFIX, type AllowedNodeType } from "@/lib/n8n-catalog/allowlist";
import { NODE_PROFILES } from "@/lib/n8n-catalog/profiles";
import type { NodeExplanation } from "@/lib/n8n-catalog/profiles/types";
import { buildFlowDetail } from "@/server/flows/view";
import { flowDetailSchema, flowExplanationSchema, type FlowExplanation } from "@/schemas/flow";
import type { FlowSpec, FlowSpecDraft } from "@/schemas/flowspec";

/** Phase 3c review fixes B1, B2, B5, B10 (D-77, D-78, D-81). */

const explain = (name: string, params: unknown): NodeExplanation =>
  NODE_PROFILES[`${NODE_TYPE_PREFIX}${name}` as AllowedNodeType].explain(params);

type DraftNode = FlowSpecDraft["nodes"][number];
const n = (key: string, name: string, params: Record<string, unknown>): DraftNode =>
  ({ key, nodeType: `${NODE_TYPE_PREFIX}${name}`, label: key.replace(/^./, (c) => c.toUpperCase()), params }) as DraftNode;

/** A chain of nodes, checked by the real FlowSpec checker. */
function chain(nodes: DraftNode[], triggerKind: "manual" | "webhook" | "schedule" = "manual"): FlowSpec {
  const draft = {
    version: 1,
    name: "Review fixes flow",
    description: "A flow used by the Phase 3c review fix tests.",
    nodes,
    edges: nodes.slice(1).map((node, index) => ({ from: nodes[index]?.key ?? "", to: node.key })),
    tests: {
      cases: [{ name: "Runs", trigger: { kind: triggerKind, payload: {} }, mocks: {}, expect: { reachedNodes: [nodes[0]?.key ?? ""] } }],
    },
  } as unknown as FlowSpecDraft;
  const result = checkFlowSpec(draft, null);
  if (!result.ok) throw new Error(`spec fails: ${JSON.stringify(result.errors)}`);
  return result.spec;
}

function explainSpec(spec: FlowSpec): FlowExplanation {
  return explainFlow(spec, compileFlow(spec).checklist);
}

/** A 389-character FieldPath: 6 parts of 64 characters. */
const LONG_PATH = Array.from({ length: 6 }, (_, i) => `${String.fromCharCode(97 + i)}`.repeat(64)).join(".");
const LONG_NAME = "k".repeat(64);

function allTexts(explanation: FlowExplanation): string[] {
  return [
    explanation.summary,
    explanation.trigger.text,
    ...explanation.steps.map((step) => step.text),
    ...explanation.needs.map((need) => need.detail),
  ];
}

function assertCaps(explanation: FlowExplanation): void {
  for (const text of allTexts(explanation)) expect(text.length).toBeLessThanOrEqual(1000);
  const { readsData, sendsMessages, writesData, callsExternal, repliesToCaller } = explanation.effects;
  for (const list of [readsData, sendsMessages, writesData, callsExternal, repliesToCaller]) {
    for (const target of list) expect(target.length).toBeLessThanOrEqual(200);
  }
  expect(flowExplanationSchema.safeParse(explanation).success).toBe(true);
}

describe("capText (D-78)", () => {
  it("keeps short strings and cuts long ones to n with an ellipsis", () => {
    expect(capText("abc", 3)).toBe("abc");
    expect(capText("abcd", 3)).toBe("ab…");
  });

  it("never leaves a lone high surrogate when the cut falls inside a pair", () => {
    // "a" + 😀 (U+D83D U+DE00): n = 3 keeps 2 units → "a" + high surrogate → dropped.
    const out = capText("a\u{1F600}bcd", 3);
    expect(out).toBe("a…");
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])/.test(out)).toBe(false);
    expect(capText("ab\u{1F600}cd", 5)).toBe("ab\u{1F600}…");
  });
});

describe("new effects (B1, D-77)", () => {
  it("postgres / supabase select and googleSheets read → readsData", () => {
    expect(explain("postgres", { operation: "select", table: "orders", limit: 5 })).toEqual({
      text: "Reads up to 5 rows from the Postgres table orders.",
      effect: { kind: "readsData", target: "Postgres table orders" },
      placeholders: [],
    });
    expect(explain("supabase", { operation: "select", table: "users", limit: 1 }).effect).toEqual({
      kind: "readsData",
      target: "Supabase table users",
    });
    expect(explain("googleSheets", { operation: "read", documentId: "YOUR_SHEET_ID", sheetName: "YOUR_TAB" }).effect).toEqual({
      kind: "readsData",
      target: "Google Sheets YOUR_SHEET_ID / YOUR_TAB",
    });
  });

  it("respondToWebhook → repliesToCaller, with and without body", () => {
    expect(explain("respondToWebhook", { statusCode: 200, body: [{ name: "ok", value: true }, { name: "count", value: 2 }] })).toEqual({
      text: "Answers the caller with status 200 and the fields ok and count.",
      effect: { kind: "repliesToCaller", target: "Status 200 with the fields ok and count" },
      placeholders: [],
    });
    expect(explain("respondToWebhook", { statusCode: 204, body: [] }).effect).toEqual({ kind: "repliesToCaller", target: "Status 204" });
  });

  it("httpRequest GET stays callsExternal only", () => {
    expect(explain("httpRequest", { method: "GET", baseUrl: "YOUR_API_URL", path: "/orders" }).effect).toEqual({
      kind: "callsExternal",
      target: "GET YOUR_API_URL/orders",
    });
  });

  it("webhook → postgres select → respondToWebhook: reads, replies, public trigger", () => {
    const spec = chain(
      [
        n("hook", "webhook", { path: "orders", method: "POST", respond: "respondNode" }),
        n("load", "postgres", { operation: "select", table: "orders", limit: 10 }),
        n("reply", "respondToWebhook", { statusCode: 200, body: [{ name: "ok", value: true }, { name: "count", value: 3 }] }),
      ],
      "webhook",
    );
    const explanation = explainSpec(spec);
    expect(explanation.effects).toEqual({
      readsData: ["Postgres table orders"],
      sendsMessages: [],
      writesData: [],
      callsExternal: [],
      repliesToCaller: ["Status 200 with the fields ok and count"],
      publicTrigger: true,
    });
    expect(explanation.summary).toBe(
      "Starts when a service sends a POST request to this flow's webhook URL (path orders). A later step sends the answer. " +
        "It has 2 steps. It reads data and answers the webhook caller. Anyone who has its webhook URL can start it.",
    );
    expect(explanation.summary.endsWith("Anyone who has its webhook URL can start it.")).toBe(true);
    expect(flowExplanationSchema.parse(explanation)).toEqual(explanation);
  });

  it("a schedule-trigger spec has publicTrigger false", () => {
    const spec = chain(
      [n("tick", "scheduleTrigger", { cron: "0 8 * * *" }), n("load", "supabase", { operation: "select", table: "users", limit: 5 })],
      "schedule",
    );
    const explanation = explainSpec(spec);
    expect(explanation.effects.publicTrigger).toBe(false);
    expect(explanation.effects.readsData).toEqual(["Supabase table users"]);
    expect(explanation.summary).toBe("Starts every day at 08:00, in your n8n time zone. It has 1 step. It reads data.");
  });
});

describe("message bodies, headers and the fields clause (B5, D-81)", () => {
  it("httpRequest lists header names", () => {
    expect(
      explain("httpRequest", {
        method: "POST",
        baseUrl: "YOUR_API_URL",
        path: "/orders",
        query: [{ name: "source", value: "n8n" }],
        headers: [{ name: "Accept", value: "application/json" }, { name: "X_Request_Id", value: "{{ $json.id }}" }],
        jsonBody: [{ name: "total", value: "{{ $json.total }}" }],
      }).text,
    ).toBe(
      'Sends a POST request to "/orders" on your API (YOUR_API_URL) with the query fields source, the headers Accept and X_Request_Id ' +
        "and a JSON body with the fields total. It uses the fields id and total.",
    );
    expect(explain("httpRequest", { method: "GET", baseUrl: "YOUR_API_URL", path: "/x", headers: [{ name: "Accept", value: "a" }] }).text).toBe(
      'Sends a GET request to "/x" on your API (YOUR_API_URL) with the headers Accept.',
    );
  });

  it("emailSend, gmail and github sentences include the body (TM, 300 characters)", () => {
    expect(
      explain("emailSend", { from: "YOUR_FROM", to: "YOUR_TO", subject: "Hi", text: "Order {{ $json.id }} for {{ $node[\"Load\"].json.name }}" }).text,
    ).toBe('Sends an email from YOUR_FROM to YOUR_TO with the subject "Hi" and the text "Order {id} for {Load: name}". It uses the fields id and Load: name.');
    expect(explain("gmail", { to: "YOUR_TO", subject: "Hi", message: "Welcome aboard" }).text).toBe(
      'Sends an email from your Gmail account to YOUR_TO with the subject "Hi" and the message "Welcome aboard".',
    );
    expect(explain("github", { owner: "YOUR_OWNER", repo: "YOUR_REPO", title: "Bug", body: "Steps:\n1. Open" }).text).toBe(
      'Opens an issue titled "Bug" with the body "Steps: 1. Open" in your GitHub repository YOUR_OWNER/YOUR_REPO.',
    );
    const long = "word ".repeat(100).trim();
    const text = explain("slack", { channel: "YOUR_CHANNEL", text: long }).text;
    const preview = /"([^"]*)"/.exec(text)?.[1] ?? "";
    expect(preview).toHaveLength(300);
    expect(preview.endsWith("…")).toBe(true);
    // The subject still uses the 80-character preview.
    const subject = explain("gmail", { to: "YOUR_TO", subject: long, message: "x" }).text;
    expect(/subject "([^"]*)"/.exec(subject)?.[1]).toHaveLength(80);
  });

  it("refs come from the full text, not the preview; 12 refs → first 10 then 'and 2 more'", () => {
    const refs = Array.from({ length: 12 }, (_, i) => `{{ $json.f${i} }}`);
    const text = `${"padding ".repeat(60)}${refs.join(" ")}`;
    const result = explain("slack", { channel: "YOUR_CHANNEL", text });
    expect(result.text.endsWith(" It uses the fields f0, f1, f2, f3, f4, f5, f6, f7, f8, f9 and 2 more.")).toBe(true);
    expect(refList(["a", "b"])).toBe("a and b");
  });

  it("both sides of a comparison count; nodes without send / write / call get no clause", () => {
    expect(paramRefs({ a: "{{ $json.x == $json.y }}", b: ["{{ $json.x }}"] })).toEqual(["x", "y"]);
    expect(explain("set", { fields: [{ name: "a", value: "{{ $json.b }}" }], keepOtherFields: true }).text).toBe(
      "Sets the fields a and keeps all other fields.",
    );
    expect(explain("respondToWebhook", { statusCode: 200, body: [] }).text).toBe("Answers the caller with status 200.");
  });
});

describe("caps on the S3c-3 worst cases (B2, D-78)", () => {
  const conditions = Array.from({ length: 5 }, () => ({ left: `{{ $json.${LONG_PATH} }}`, op: "notContains", right: "x".repeat(300) }));
  // 30 refs of about 50 characters, padded to exactly 2,000 characters.
  const longRefs = Array.from({ length: 30 }, (_, i) => `{{ $json.${"r".repeat(48)}${String(i).padStart(2, "0")} }}`).join(" ");
  const slackText = `${longRefs} ${"y".repeat(2000 - longRefs.length - 1)}`;
  const worst = chain(
    [
      n("start", "manualTrigger", {}),
      n("check", "if", { conditions, combine: "and" }),
      n("keep", "filter", { conditions, combine: "or" }),
      n("order", "sort", { by: Array.from({ length: 3 }, () => ({ field: LONG_PATH, order: "asc" })) }),
      n("dedupe", "removeDuplicates", { fields: Array.from({ length: 10 }, () => LONG_PATH) }),
      n("rename", "renameKeys", { keys: Array.from({ length: 20 }, (_, i) => ({ from: `${LONG_PATH.slice(0, 385)}${i}`, to: `${LONG_NAME.slice(0, 60)}${i}` })) }),
      n("post", "slack", { channel: "YOUR_SLACK_CHANNEL", text: slackText }),
    ],
  );

  it("every text ≤ 1,000, every target ≤ 200, the explanation parses", () => {
    const explanation = explainSpec(worst);
    assertCaps(explanation);
    expect(slackText).toHaveLength(2000);
    expect(explanation.steps.find((step) => step.nodeKey === "post")?.text).toContain("and 20 more.");
  });

  it("the whole FlowDetail parses with flowDetailSchema", () => {
    const compiled = compileFlow(worst);
    const detail = buildFlowDetail(
      {
        id: "f1000000-0000-4000-8000-000000000001",
        user_id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
        recommendation_id: "e0000000-0000-4000-8000-000000000001",
        name: "Worst case",
        status: "ready",
        error_code: null,
        created_at: "2026-12-01T10:00:00+00:00",
        platform: "n8n",
        flow_spec: worst,
        n8n_json: compiled.workflow,
        setup_checklist: compiled.checklist,
        catalog_version: "1",
        n8n_version: "1",
        test_spec: null,
      },
      {
        analysisId: "44444444-4444-4444-8444-444444444441",
        projectId: "33333333-3333-4333-8333-333333333333",
        repoFullName: "acme/shop",
        category: "other",
      },
    );
    expect(detail.explanation).not.toBeNull();
    expect(flowDetailSchema.safeParse(detail).success).toBe(true);
  });
});
