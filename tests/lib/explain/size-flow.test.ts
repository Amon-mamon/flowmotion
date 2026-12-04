// @vitest-environment node
import { readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { layoutFlow } from "@/lib/compiler";
import { explainFlow } from "@/lib/explain/flow";
import { flowSize } from "@/lib/explain/size";
import { NODE_TYPE_PREFIX } from "@/lib/n8n-catalog/allowlist";
import { nodeProfile } from "@/lib/n8n-catalog/profiles";
import { flowExplanationSchema, flowSizeInfoSchema } from "@/schemas/flow";
import type { FlowSpec, FlowSpecNode, RequiredCredential } from "@/schemas/flowspec";

import { compileSpec, loadSpec, SPEC_NAMES } from "../flow/helpers";

/** Phase 3c (D-73, D-75): flow size and explanation, built by code. */

const node = (index: number, name: string): FlowSpecNode => ({
  key: `n${index}`,
  nodeType: `${NODE_TYPE_PREFIX}${name}` as FlowSpecNode["nodeType"],
  label: `Node ${index}`,
  params: {},
});

function shape(names: readonly string[], credentials: readonly string[] = []): Pick<FlowSpec, "nodes" | "requiredCredentials"> {
  return {
    nodes: names.map((name, index) => node(index, name)),
    requiredCredentials: credentials.map((type) => ({ type, usedBy: [] }) as unknown as RequiredCredential),
  };
}

const many = (count: number, first = "manualTrigger") => [first, ...Array.from({ length: count - 1 }, () => "set")];

describe("flowSize (contract section 7 'Flow size')", () => {
  it.each([
    ["3 nodes, no service", shape(many(3)), { level: "quick", steps: 3, services: 0, branchPoints: 0 }],
    ["4 nodes", shape(many(4)), { level: "standard", steps: 4, services: 0, branchPoints: 0 }],
    ["7 nodes", shape(many(7)), { level: "standard", steps: 7, services: 0, branchPoints: 0 }],
    ["8 nodes", shape(many(8)), { level: "advanced", steps: 8, services: 0, branchPoints: 0 }],
    ["1 service", shape(many(2), ["Slack"]), { level: "quick", steps: 2, services: 1, branchPoints: 0 }],
    ["2 services", shape(many(2), ["Slack", "SMTP"]), { level: "standard", steps: 2, services: 2, branchPoints: 0 }],
    ["3 services", shape(many(3), ["Slack", "SMTP", "Postgres"]), { level: "advanced", steps: 3, services: 3, branchPoints: 0 }],
    [
      "httpRequest counted once",
      shape(["manualTrigger", "httpRequest", "httpRequest"], ["Slack"]),
      { level: "standard", steps: 3, services: 2, branchPoints: 0 },
    ],
    ["0 branch points", shape(["manualTrigger", "filter", "merge"]), { level: "quick", steps: 3, services: 0, branchPoints: 0 }],
    ["1 branch point", shape(["manualTrigger", "if", "noOp"]), { level: "standard", steps: 3, services: 0, branchPoints: 1 }],
    ["2 branch points", shape(["manualTrigger", "if", "switch"]), { level: "advanced", steps: 3, services: 0, branchPoints: 2 }],
    ["splitInBatches counts", shape(["manualTrigger", "splitInBatches"]), { level: "standard", steps: 2, services: 0, branchPoints: 1 }],
  ])("%s", (_name, spec, expected) => {
    const size = flowSize(spec);
    expect(size).toEqual(expected);
    expect(flowSizeInfoSchema.safeParse(size).success).toBe(true);
  });

  it("duplicate credential types count once", () => {
    expect(flowSize(shape(many(2), ["Slack", "Slack"])).services).toBe(1);
  });
});

const MESSAGING = new Set(["emailSend", "gmail", "slack", "discord", "telegram"].map((n) => `${NODE_TYPE_PREFIX}${n}`));
const WRITING_ALWAYS = new Set(["airtable", "notion", "github"].map((n) => `${NODE_TYPE_PREFIX}${n}`));

function allStrings(value: unknown): string[] {
  if (typeof value === "string") return [value];
  if (Array.isArray(value)) return value.flatMap(allStrings);
  if (value !== null && typeof value === "object") return Object.values(value).flatMap(allStrings);
  return [];
}

describe.each(SPEC_NAMES)("explainFlow on conformance spec %s", (name) => {
  const spec = loadSpec(name);
  const { checklist } = compileSpec(name);
  const explanation = explainFlow(spec, checklist);
  const trigger = spec.nodes.find((item) => nodeProfile(item.nodeType)?.isTrigger === true);

  it("passes every DTO cap", () => {
    expect(flowExplanationSchema.safeParse(explanation).success).toBe(true);
  });

  it("trigger is the trigger node; one step per other node, positions 1..n in layout order", () => {
    expect(explanation.trigger.nodeKey).toBe(trigger?.key);
    expect(explanation.trigger.title).toBe(trigger?.label);
    const others = spec.nodes.filter((item) => item !== trigger);
    expect(explanation.steps).toHaveLength(others.length);
    expect(new Set(explanation.steps.map((step) => step.nodeKey))).toEqual(new Set(others.map((item) => item.key)));
    expect(explanation.steps.map((step) => step.position)).toEqual(others.map((_, index) => index + 1));
    const layout = layoutFlow(spec.nodes, spec.edges);
    const coords = explanation.steps.map((step) => layout.get(step.nodeKey) ?? { x: -1, y: -1 });
    for (let index = 1; index < coords.length; index += 1) {
      const previous = coords[index - 1] ?? { x: 0, y: 0 };
      const current = coords[index] ?? { x: 0, y: 0 };
      expect(previous.x < current.x || (previous.x === current.x && previous.y < current.y)).toBe(true);
    }
    for (const step of explanation.steps) {
      expect(step.title).toBe(spec.nodes.find((item) => item.key === step.nodeKey)?.label);
    }
  });

  it("every checklist credential and placeholder appears once in needs, in checklist order", () => {
    expect(explanation.needs.map((need) => [need.kind, need.label])).toEqual([
      ...checklist.credentials.map((entry) => ["credential", entry.name]),
      ...checklist.placeholders.map((entry) => ["placeholder", entry.name]),
    ]);
    for (const need of explanation.needs.filter((item) => item.kind === "credential")) {
      expect(need.detail.startsWith(`Connect your ${need.label} account in n8n`)).toBe(true);
    }
  });

  it("every messaging, writing and httpRequest node contributes its effect", () => {
    for (const item of spec.nodes) {
      const effect = nodeProfile(item.nodeType)?.explain(item.params).effect ?? null;
      const writes =
        WRITING_ALWAYS.has(item.nodeType) ||
        (["postgres", "supabase"].some((n) => item.nodeType === `${NODE_TYPE_PREFIX}${n}`) && item.params.operation === "insert") ||
        (item.nodeType === `${NODE_TYPE_PREFIX}googleSheets` && item.params.operation === "append");
      if (MESSAGING.has(item.nodeType)) {
        expect(effect?.kind).toBe("sendsMessages");
        expect(explanation.effects.sendsMessages).toContain(effect?.target);
      } else if (writes) {
        expect(effect?.kind).toBe("writesData");
        expect(explanation.effects.writesData).toContain(effect?.target);
      } else if (item.nodeType === `${NODE_TYPE_PREFIX}httpRequest`) {
        expect(effect?.kind).toBe("callsExternal");
        expect(explanation.effects.callsExternal).toContain(effect?.target);
      } else if (
        (["postgres", "supabase"].some((n) => item.nodeType === `${NODE_TYPE_PREFIX}${n}`) && item.params.operation === "select") ||
        (item.nodeType === `${NODE_TYPE_PREFIX}googleSheets` && item.params.operation === "read")
      ) {
        expect(effect?.kind).toBe("readsData");
        expect(explanation.effects.readsData).toContain(effect?.target);
      } else if (item.nodeType === `${NODE_TYPE_PREFIX}respondToWebhook`) {
        expect(effect?.kind).toBe("repliesToCaller");
        expect(explanation.effects.repliesToCaller).toContain(effect?.target);
      } else {
        expect(effect).toBeNull();
      }
    }
    const { publicTrigger, ...lists } = explanation.effects;
    expect(publicTrigger).toBe(trigger?.nodeType === `${NODE_TYPE_PREFIX}webhook`);
    for (const list of Object.values(lists)) expect(new Set(list).size).toBe(list.length);
    for (const list of Object.values(lists)) for (const target of list) expect(target.length).toBeLessThanOrEqual(200);
    for (const text of [explanation.summary, explanation.trigger.text, ...explanation.steps.map((step) => step.text)]) {
      expect(text.length).toBeLessThanOrEqual(1000);
    }
    expect(flowExplanationSchema.parse(explanation)).toEqual(explanation);
  });

  it("no text contains {{ or starts with =", () => {
    for (const text of allStrings(explanation)) {
      expect(text).not.toContain("{{");
      expect(text.startsWith("=")).toBe(false);
    }
  });

  it("is deterministic (two runs deep-equal)", () => {
    expect(explainFlow(loadSpec(name), compileSpec(name).checklist)).toEqual(explanation);
  });

  it("summary = trigger text + step count + effects", () => {
    const n = explanation.steps.length;
    expect(explanation.summary.startsWith(`${explanation.trigger.text} It has ${n} ${n === 1 ? "step" : "steps"}.`)).toBe(true);
  });
});

describe("explainFlow rules", () => {
  const base = (): FlowSpec => ({
    version: 1,
    name: "Example",
    description: "An example flow for the tests.",
    nodes: [
      { key: "start", nodeType: "n8n-nodes-base.manualTrigger", label: "Start", params: {} },
      { key: "post", nodeType: "n8n-nodes-base.slack", label: "Post", params: { channel: "YOUR_SLACK_CHANNEL", text: "Hi" } },
      { key: "save", nodeType: "n8n-nodes-base.postgres", label: "Save", params: { operation: "insert", table: "t", columns: [{ name: "a", value: 1 }] } },
      { key: "call", nodeType: "n8n-nodes-base.httpRequest", label: "Call", params: { method: "GET", baseUrl: "YOUR_API_URL", path: "/x" } },
    ],
    edges: [
      { from: "start", to: "post" },
      { from: "post", to: "save" },
      { from: "save", to: "call" },
    ],
    tests: { cases: [] },
    requiredCredentials: [],
  });

  it("summary joins the effect parts; needs details follow the templates", () => {
    const explanation = explainFlow(base(), {
      credentials: [
        { name: "Slack", usedBy: ["Post"] },
        { name: "Postgres", usedBy: [] },
      ],
      placeholders: [
        { name: "YOUR_API_URL", usedBy: ["Call"] },
        { name: "YOUR_OTHER", usedBy: [] },
        { name: "YOUR_SLACK_CHANNEL", usedBy: ["Post", "Save"] },
      ],
      warnings: [],
    });
    expect(explanation.summary).toBe(
      "Starts when you click Execute workflow in n8n. It has 3 steps. It sends messages, writes data and calls an API.",
    );
    expect(explanation.needs).toEqual([
      { kind: "credential", label: "Slack", detail: "Connect your Slack account in n8n on: Post." },
      { kind: "credential", label: "Postgres", detail: "Connect your Postgres account in n8n." },
      { kind: "placeholder", label: "YOUR_API_URL", detail: "The base address of your API. Used by Call." },
      { kind: "placeholder", label: "YOUR_OTHER", detail: "A value to fill in." },
      { kind: "placeholder", label: "YOUR_SLACK_CHANNEL", detail: "The Slack channel to post in. Used by Post, Save." },
    ]);
  });

  it("one step, no effects; no further steps", () => {
    const one = base();
    one.nodes = one.nodes.slice(0, 1).concat([{ key: "w", nodeType: "n8n-nodes-base.wait", label: "Wait", params: { seconds: 5 } }]);
    one.edges = [{ from: "start", to: "w" }];
    expect(explainFlow(one, { credentials: [], placeholders: [], warnings: [] }).summary).toBe(
      "Starts when you click Execute workflow in n8n. It has 1 step.",
    );
    const none = base();
    none.nodes = none.nodes.slice(0, 1);
    none.edges = [];
    expect(explainFlow(none, { credentials: [], placeholders: [], warnings: [] }).summary).toBe(
      "Starts when you click Execute workflow in n8n. It has no further steps.",
    );
  });

  it("throws on unreadable params (the view falls back to STORED_FLOW_UNREADABLE)", () => {
    const bad = base();
    bad.nodes[1] = { key: "post", nodeType: "n8n-nodes-base.slack", label: "Post", params: { channel: "#general", text: "Hi" } };
    expect(() => explainFlow(bad, { credentials: [], placeholders: [], warnings: [] })).toThrow();
  });
});

/**
 * Module specifiers of a source text: `import … from "x"`, `import "x"`,
 * `export … from "x"`, `import("x")`, `require("x")` (R3c-10).
 */
function specifiers(text: string): string[] {
  const out: string[] = [];
  const patterns = [
    /\b(?:import|export)\s[^;]*?\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g,
    /\brequire\s*\(\s*["']([^"']+)["']\s*\)/g,
  ];
  for (const pattern of patterns) for (const match of text.matchAll(pattern)) if (match[1] !== undefined) out.push(match[1]);
  return out;
}

/** Repo-relative module path without extension or `/index`, or null for a package. */
function resolveSpecifier(root: string, fromFile: string, specifier: string): string | null {
  let absolute: string;
  if (specifier.startsWith("@/")) absolute = join(root, "src", specifier.slice(2));
  else if (specifier.startsWith(".")) absolute = resolve(dirname(fromFile), specifier);
  else return null;
  return relative(root, absolute)
    .replace(/\\/g, "/")
    .replace(/\.(?:ts|tsx|js|mjs)$/, "")
    .replace(/\/index$/, "");
}

describe("source rules (contract section 11 'Phase 3c' item 8; review fixes B9, R3c-10)", () => {
  const root = resolve(process.cwd());
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) return entry === "node_modules" ? [] : files(full);
      return /\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [full] : [];
    });
  }
  const sources = [...files(join(root, "src")), ...files(join(root, "supabase", "functions"))];

  const importsOf = (file: string, text: string) =>
    specifiers(text).map((specifier) => resolveSpecifier(root, file, specifier));

  const importers = (module: string) =>
    sources
      .filter((file) => importsOf(file, readFileSync(file, "utf8")).includes(module))
      .map((file) => relative(root, file).replace(/\\/g, "/"))
      .sort();

  it("the matcher finds every import form, alias and relative (negative fixtures)", () => {
    const fixture = join(root, "src", "lib", "jobs", "fixture.ts");
    const cases = [
      'import { explainFlow } from "@/lib/explain/flow";',
      'import type { X } from "../explain/flow";',
      'import "@/lib/explain/flow";',
      'export { explainFlow } from "../explain/flow.ts";',
      'export * from "@/lib/explain/flow";',
      'const m = await import("@/lib/explain/flow");',
      'const m = import( "../explain/flow" );',
      'const m = require("../explain/flow");',
      "const m = require('@/lib/explain/flow');",
      'import {\n  explainFlow,\n} from "../explain/flow";',
    ];
    for (const text of cases) expect(importsOf(fixture, text)).toContain("src/lib/explain/flow");
    expect(importsOf(fixture, 'import { x } from "@/lib/explain/flowing";')).not.toContain("src/lib/explain/flow");
    expect(importsOf(fixture, 'import { x } from "zod";')).toEqual([null]);
  });

  it("src/lib/explain/flow.ts is imported only by the n8n platform adapter (Phase 5a, D-120); size.ts only by view.ts and data.ts (D-84)", () => {
    // Phase 5a (D-120): view.ts reaches explainFlow through the platform registry.
    expect(importers("src/lib/explain/flow")).toEqual(["src/lib/platforms/n8n.ts"]);
    // GET /api/flows computes the list size in data.ts (contract section 6); never worker code.
    expect(importers("src/lib/explain/size")).toEqual(["src/server/flows/data.ts", "src/server/flows/view.ts"]);
  });

  it("no file under src/lib/jobs/** or supabase/functions/** imports flow.ts or size.ts", () => {
    const worker = sources.filter((file) => {
      const rel = relative(root, file).replace(/\\/g, "/");
      return rel.startsWith("src/lib/jobs/") || rel.startsWith("supabase/functions/");
    });
    expect(worker.length).toBeGreaterThan(0);
    for (const file of worker) {
      const resolved = importsOf(file, readFileSync(file, "utf8"));
      expect(resolved).not.toContain("src/lib/explain/flow");
      expect(resolved).not.toContain("src/lib/explain/size");
    }
  });

  it("src/lib/explain/** imports nothing from src/server or next", () => {
    for (const file of files(join(root, "src", "lib", "explain"))) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/from "@\/server\//);
      expect(text).not.toMatch(/from "next[/"]/);
      expect(text).not.toMatch(/\bnew Date\b|Date\.now|toLocale|Intl\./);
    }
  });
  it("Phase 3d B7 / Phase 5a: src/lib/setup-guides/** is imported only by the n8n platform adapter (and its own files)", () => {
    const outside = (target: string) =>
      importers(target).filter((file) => !file.startsWith("src/lib/setup-guides/"));
    for (const target of ["src/lib/setup-guides/build", "src/lib/setup-guides/content", "src/lib/setup-guides/hints", "src/lib/setup-guides/version"]) {
      const users = outside(target);
      expect(users.every((file) => file === "src/lib/platforms/n8n.ts" || file === "src/lib/platforms/types.ts")).toBe(true);
    }
    // Phase 5a (D-120): view.ts reaches buildSetupGuide through the platform registry
    // (types.ts imports only the BuildSetupGuideInput type).
    expect(outside("src/lib/setup-guides/build")).toEqual(["src/lib/platforms/n8n.ts", "src/lib/platforms/types.ts"]);
  });

  it("Phase 3d B7: no worker file imports setup guides; services/** and setup-guides/** import nothing from src/server or next", () => {
    const worker = sources.filter((file) => {
      const rel = relative(root, file).replace(/\\/g, "/");
      return rel.startsWith("src/lib/jobs/") || rel.startsWith("supabase/functions/");
    });
    for (const file of worker) {
      for (const resolved of importsOf(file, readFileSync(file, "utf8"))) {
        expect(resolved?.startsWith("src/lib/setup-guides") ?? false).toBe(false);
      }
    }
    for (const dir of [["src", "lib", "services"], ["src", "lib", "setup-guides"]]) {
      const list = files(join(root, ...dir));
      expect(list.length).toBeGreaterThan(0);
      for (const file of list) {
        const text = readFileSync(file, "utf8");
        for (const resolved of importsOf(file, text)) expect(resolved?.startsWith("src/server") ?? false).toBe(false);
        expect(text).not.toMatch(/from "next[/"]/);
        expect(text).not.toMatch(/\bnew Date\b|Date\.now|toLocale|Intl\./);
      }
    }
  });

  it("Phase 3d B7: setup-guides import only schemas, explain text/cron, n8n-catalog, services, and each other", () => {
    for (const file of files(join(root, "src", "lib", "setup-guides"))) {
      for (const resolved of importsOf(file, readFileSync(file, "utf8"))) {
        if (resolved === null) continue;
        const allowed =
          resolved.startsWith("src/schemas/") ||
          resolved === "src/lib/explain/text" ||
          resolved === "src/lib/explain/cron" ||
          resolved.startsWith("src/lib/n8n-catalog") ||
          resolved.startsWith("src/lib/services/") ||
          resolved.startsWith("src/lib/setup-guides/");
        expect(allowed, `${file} imports ${resolved}`).toBe(true);
      }
    }
  });
});
