// @vitest-environment node
/**
 * BUG-1 (README-EXPORTED-N8N-BUGS.md, D-91): rule F13. n8n's webhook output is
 * { headers, params, query, body, webhookUrl, executionMode }, so a node
 * directly after the webhook that reads `$json.<field>` gets `undefined` and
 * silently takes the wrong branch. F13 refuses such drafts; the 3-call loop
 * feeds the rule back to the model.
 */
import { describe, expect, it } from "vitest";

import { checkFlowSpec, parseTemplate, type FlowSpecError } from "@/lib/flowspec";
import { compileFlow } from "@/lib/compiler";
import { explainFlow } from "@/lib/explain/flow";
import { FEEDBACK_HINTS, previousErrorsBlock, staticPromptPart } from "@/lib/generation/prompt";
import { parseFlowSpecDraft } from "@/lib/generation/parse";
import { nodeProfile } from "@/lib/n8n-catalog/profiles";
import type { FlowSpecDraft } from "@/schemas/flowspec";
import { n8nPlatform } from "@/lib/platforms/n8n";

/** The owner's flow: webhook → if → set → emailSend, with the given expressions. */
function ownerFlow(paths: { start: string; tomorrow: string; status: string; name: string; plate: string }): FlowSpecDraft {
  return {
    version: 1,
    name: "Reservation reminder",
    description: "Emails the team when a reservation starts tomorrow.",
    nodes: [
      {
        key: "hook",
        nodeType: "n8n-nodes-base.webhook",
        label: "Webhook",
        params: { path: "reservation", method: "POST", respond: "immediately" },
      },
      {
        key: "starts_tomorrow",
        nodeType: "n8n-nodes-base.if",
        label: "Starts Tomorrow",
        params: {
          conditions: [
            { left: `{{ ${paths.start} }}`, op: "equals", right: `{{ ${paths.tomorrow} }}` },
            { left: `{{ ${paths.status} }}`, op: "equals", right: "On Reservation" },
          ],
          combine: "and",
        },
      },
      {
        key: "reminder",
        nodeType: "n8n-nodes-base.set",
        label: "Build Reminder",
        params: {
          fields: [{ name: "reminder_text", value: `{{ ${paths.name} }} ({{ ${paths.plate} }}) starts tomorrow` }],
          keepOtherFields: false,
        },
      },
      {
        key: "email",
        nodeType: "n8n-nodes-base.emailSend",
        label: "Email Team",
        params: {
          from: "YOUR_FROM_EMAIL",
          to: "YOUR_TEAM_EMAIL",
          subject: "Reservation starts tomorrow",
          text: "{{ $json.reminder_text }}",
        },
      },
    ],
    edges: [
      { from: "hook", to: "starts_tomorrow" },
      { from: "starts_tomorrow", to: "reminder", output: 0 },
      { from: "reminder", to: "email" },
    ],
    tests: {
      cases: [
        {
          name: "starts tomorrow",
          trigger: {
            kind: "webhook",
            payload: { body: { start_date: "2026-12-03", tomorrow_date: "2026-12-03", status: "On Reservation" } },
          },
          mocks: { email: { ok: true } },
          expect: { reachedNodes: ["hook", "starts_tomorrow", "reminder", "email"] },
        },
      ],
    },
  };
}

const ROOT_PATHS = {
  start: "$json.start_date",
  tomorrow: "$json.tomorrow_date",
  status: "$json.status",
  name: '$node["Webhook"].json.full_name',
  plate: '$node["Webhook"].json.car_plate_number',
};
const BODY_PATHS = {
  start: "$json.body.start_date",
  tomorrow: "$json.body.tomorrow_date",
  status: "$json.body.status",
  name: '$node["Webhook"].json.body.full_name',
  plate: '$node["Webhook"].json.body.car_plate_number',
};

function errorsOf(draft: FlowSpecDraft): FlowSpecError[] {
  const result = checkFlowSpec(draft, null);
  return result.ok ? [] : result.errors;
}

describe("F13: webhook payload paths (BUG-1)", () => {
  it("1. webhook → if with $json.start_date is refused as F13 on the if node, and becomes feedback with its position", () => {
    const draft = ownerFlow({ ...BODY_PATHS, start: "$json.start_date" });
    expect(errorsOf(draft)).toEqual([{ rule: "F13", nodeKey: "starts_tomorrow" }]);

    const parsed = parseFlowSpecDraft(JSON.stringify(draft), [], n8nPlatform);
    expect(parsed).toMatchObject({ ok: false, reason: "invalid_output", feedback: [{ rule: "F13", node: 2 }] });
    const block = previousErrorsBlock([{ rule: "F13", node: 2 }]);
    expect(block).toContain(`- F13 (node 2): ${FEEDBACK_HINTS.F13}`);
    expect(block).toContain("$json.body.<field>");
  });

  it("the owner's exported draft (all root paths) is refused on the if and the set node", () => {
    expect(errorsOf(ownerFlow(ROOT_PATHS))).toEqual([
      { rule: "F13", nodeKey: "starts_tomorrow" },
      { rule: "F13", nodeKey: "reminder" },
    ]);
  });

  it("2. webhook → if with $json.body.start_date passes", () => {
    expect(checkFlowSpec(ownerFlow(BODY_PATHS), null).ok).toBe(true);
  });

  it("3. webhook → set → email with $json.<assigned field> still passes (no over-reach after set)", () => {
    const draft = ownerFlow(BODY_PATHS);
    // The email node reads $json.reminder_text, a root field the Set node created.
    expect(draft.nodes[3]?.params.text).toBe("{{ $json.reminder_text }}");
    expect(checkFlowSpec(draft, null).ok).toBe(true);
  });

  it('$node["Webhook"].json.<field> is refused on any downstream node; .json.body.<field> passes', () => {
    const draft = ownerFlow({ ...BODY_PATHS, name: '$node["Webhook"].json.full_name' });
    expect(errorsOf(draft)).toEqual([{ rule: "F13", nodeKey: "reminder" }]);
    // Also two hops away: the email node.
    const deep = ownerFlow(BODY_PATHS);
    const email = deep.nodes[3];
    if (email === undefined) throw new Error("fixture");
    email.params = { ...email.params, subject: '{{ $node["Webhook"].json.status }}' };
    expect(errorsOf(deep)).toEqual([{ rule: "F13", nodeKey: "email" }]);
    email.params = { ...email.params, subject: '{{ $node["Webhook"].json.body.status }}' };
    expect(checkFlowSpec(deep, null).ok).toBe(true);
  });

  it("every webhook output field is accepted, in dot and bracket form; an index or other head is refused", () => {
    for (const head of ["body", "headers", "params", "query", "webhookUrl", "executionMode"]) {
      expect(checkFlowSpec(ownerFlow({ ...BODY_PATHS, status: `$json.${head}.x` }), null).ok).toBe(true);
    }
    expect(checkFlowSpec(ownerFlow({ ...BODY_PATHS, status: '$json["body"]["status"]' }), null).ok).toBe(true);
    expect(errorsOf(ownerFlow({ ...BODY_PATHS, status: '$json["status"]' }))).toEqual([
      { rule: "F13", nodeKey: "starts_tomorrow" },
    ]);
    expect(errorsOf(ownerFlow({ ...BODY_PATHS, status: "$json[0]" }))).toEqual([
      { rule: "F13", nodeKey: "starts_tomorrow" },
    ]);
    // Case matters: n8n's field is `body`.
    expect(errorsOf(ownerFlow({ ...BODY_PATHS, status: "$json.Body.status" }))).toEqual([
      { rule: "F13", nodeKey: "starts_tomorrow" },
    ]);
  });

  it("R3d-9 (a): a node fed by the webhook and another node is not checked for root $json paths", () => {
    // reminder has two incoming edges: from the if node and straight from the webhook.
    const draft = ownerFlow({ ...BODY_PATHS, name: "$json.full_name" });
    draft.edges = [...draft.edges, { from: "hook", to: "reminder" }];
    const result = checkFlowSpec(draft, null);
    expect(result.ok ? [] : result.errors).toEqual([]);
    // Control: with only the webhook edge the same path is refused.
    const direct = ownerFlow({ ...BODY_PATHS, name: "$json.full_name" });
    direct.edges = [
      { from: "hook", to: "starts_tomorrow" },
      { from: "hook", to: "reminder" },
      { from: "reminder", to: "email" },
    ];
    expect(errorsOf(direct)).toEqual([{ rule: "F13", nodeKey: "reminder" }]);
  });

  it("R3d-9 (b): $json.Body.x (wrong case) right after the webhook fails with F13", () => {
    expect(errorsOf(ownerFlow({ ...BODY_PATHS, start: "$json.Body.x" }))).toEqual([
      { rule: "F13", nodeKey: "starts_tomorrow" },
    ]);
    expect(checkFlowSpec(ownerFlow({ ...BODY_PATHS, start: "$json.body.x" }), null).ok).toBe(true);
  });

  it("does not apply to non-webhook triggers", () => {
    const draft = ownerFlow(ROOT_PATHS);
    draft.nodes[0] = { key: "hook", nodeType: "n8n-nodes-base.manualTrigger", label: "Webhook", params: {} };
    const tests = draft.tests as { cases: { trigger: { kind: string; payload?: unknown } }[] };
    for (const testCase of tests.cases) testCase.trigger = { kind: "manual", payload: {} };
    expect(errorsOf(draft)).toEqual([]);
  });

  it("parseTemplate reports each reference's node and first segment", () => {
    const parsed = parseTemplate('{{ $json.body.a }} and {{ $node["Hook"].json[0] == $json["q"] }}');
    expect(parsed.ok && parsed.refs).toEqual([
      { node: null, head: "body" },
      { node: "Hook", head: null },
      { node: null, head: "q" },
    ]);
  });
});

describe("F13: prompt and explanation", () => {
  it("the webhook profile reference and the F-list say payload fields are $json.body.<field>", () => {
    const sentence = "On the node directly after the webhook, payload fields are $json.body.<field>; never $json.<field>";
    expect(nodeProfile("n8n-nodes-base.webhook")?.promptReference).toContain(sentence);
    expect(staticPromptPart(n8nPlatform)).toContain(`F13 ${sentence}`);
  });

  it("explain() for the corrected owner flow reads the body paths plainly", () => {
    const result = checkFlowSpec(ownerFlow(BODY_PATHS), null);
    if (!result.ok) throw new Error("fixture");
    const explanation = explainFlow(result.spec, compileFlow(result.spec).checklist);
    const text = JSON.stringify(explanation);
    // The If step names the payload fields; the step after Set names Set's own field.
    expect(text).toContain('Checks whether \\"{body.start_date}\\" is \\"{body.tomorrow_date}\\"');
    expect(text).toContain('\\"{reminder_text}\\"');
    expect(text).not.toContain("{{");
    expect(text).not.toContain("$json");
  });
});
