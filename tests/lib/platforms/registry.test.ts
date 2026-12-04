// @vitest-environment node
/**
 * Phase 5a B7 (D-119..D-122): the platform registry, derived capabilities,
 * the restricted test platform (drafts, prompt limit lines, F1 / F2), and
 * the source rules of P2.
 */
import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative, resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { analysisInstructions, analysisSystemPrompt, buildAnalysisPrompt, parseDrafts, REPO_FILE_TAG_SIZING } from "@/lib/analysis/prompt";
import { checkFlowSpec } from "@/lib/flowspec/check";
import { buildGenerationPrompt, generationSystemPrompt } from "@/lib/generation/prompt";
import { parseFlowSpecDraft } from "@/lib/generation/parse";
import { ALLOWED_NODE_TYPES, CREDENTIAL_NAMES, NODE_TYPE_PREFIX, type AllowedNodeType } from "@/lib/n8n-catalog/allowlist";
import {
  capabilitiesOf,
  capabilityLimitLines,
  getPlatform,
  PLATFORMS,
  resolvePlatform,
} from "@/lib/platforms";
import { LIVE_PLATFORM_IDS, PLATFORM_IDS, PLATFORM_LABELS } from "@/schemas/platform";

import { baseDraft } from "../flow/helpers";
import { GOLDEN_GENERATION_INPUT, GOLDEN_TAG } from "./prompt-inputs";
import { restrictedPlatform } from "./restricted";

const type = (name: string) => `${NODE_TYPE_PREFIX}${name}` as AllowedNodeType;

describe("registry", () => {
  it("has exactly the live platforms; every known id has a label", () => {
    expect(Object.keys(PLATFORMS)).toEqual([...LIVE_PLATFORM_IDS]);
    for (const id of PLATFORM_IDS) expect(PLATFORM_LABELS[id].length).toBeGreaterThan(0);
    expect(getPlatform("n8n").label).toBe(PLATFORM_LABELS.n8n);
    expect(getPlatform("n8n").id).toBe("n8n");
  });

  it("n8n: all 32 steps, all 10 credentials, every capability", () => {
    const n8n = getPlatform("n8n");
    expect(n8n.steps).toEqual(ALLOWED_NODE_TYPES);
    expect(n8n.steps).toHaveLength(32);
    expect(n8n.credentials).toEqual(CREDENTIAL_NAMES);
    expect(n8n.capabilities).toEqual(capabilitiesOf(n8n.steps, 40));
    expect(n8n.capabilities).toEqual({
      triggers: ["webhook", "schedule", "manual"],
      branching: true,
      loops: true,
      merge: true,
      respondToCaller: true,
      maxSteps: 40,
    });
    expect(capabilityLimitLines(n8n)).toEqual([]);
  });

  it("capabilitiesOf on hand-made subsets", () => {
    const all = [...ALLOWED_NODE_TYPES];
    expect(capabilitiesOf(all.filter((t) => t !== type("splitInBatches")), 40).loops).toBe(false);
    expect(capabilitiesOf(all.filter((t) => t !== type("webhook")), 40).triggers).toEqual(["schedule", "manual"]);
    expect(capabilitiesOf(all.filter((t) => t !== type("merge")), 40).merge).toBe(false);
    expect(capabilitiesOf(all.filter((t) => t !== type("respondToWebhook")), 40).respondToCaller).toBe(false);
    const noBranch = all.filter((t) => ![type("if"), type("switch"), type("filter")].includes(t));
    expect(capabilitiesOf(noBranch, 40).branching).toBe(false);
    expect(capabilitiesOf([type("if")], 40).branching).toBe(true);
    expect(capabilitiesOf([], 3)).toEqual({ triggers: [], branching: false, loops: false, merge: false, respondToCaller: false, maxSteps: 3 });
  });

  it("resolvePlatform: live → entry; coming soon, unknown, or not a string → null", () => {
    expect(resolvePlatform("n8n")).toBe(PLATFORMS.n8n);
    for (const value of ["make", "activepieces", "zapier", "x", "N8N", "", null, undefined, 42, {}, ["n8n"]]) {
      expect(resolvePlatform(value)).toBeNull();
    }
  });
});

describe("restricted test platform (plumbing)", () => {
  const sent = ["src/orders.ts"];
  const draft = (overrides: Record<string, unknown> = {}) => ({
    title: "Daily summary to Slack",
    description: "Posts a daily summary of new orders to Slack.",
    trigger_kind: "schedule",
    confidence: 0.8,
    source_files: ["src/orders.ts"],
    required_credentials: ["Slack"],
    risk_level: "low",
    node_types: [type("scheduleTrigger"), type("slack")],
    rationale: "The team wants a daily view of orders.",
    ...overrides,
  });

  it("its capabilities are derived and its limit lines are the exact copy", () => {
    expect(restrictedPlatform.capabilities).toEqual(capabilitiesOf(restrictedPlatform.steps, 5));
    expect(restrictedPlatform.credentials).toEqual(["SMTP", "Slack"]);
    expect(capabilityLimitLines(restrictedPlatform)).toEqual([
      'Restricto cannot start an automation by a webhook; never use trigger_kind "webhook".',
      "Restricto automations here have no branches; recommend only automations whose steps run one after another.",
      "Restricto automations here cannot loop over items in batches.",
      "Restricto automations here cannot join two branches back together.",
      "Restricto automations here cannot answer the caller of a webhook.",
      "Each automation has at most 5 steps.",
    ]);
    const noSchedule = { label: "X", capabilities: { ...restrictedPlatform.capabilities, triggers: ["webhook"] as const } };
    expect(capabilityLimitLines(noSchedule).slice(0, 2)).toEqual([
      'X cannot start an automation by a schedule; never use trigger_kind "schedule".',
      'X cannot start an automation by hand; never use trigger_kind "manual".',
    ]);
  });

  it("drafts: steps outside the catalog → droppedUnknownNodeTypes; a trigger it lacks → droppedPlatform; credentials removed", () => {
    const text = JSON.stringify([
      draft(),
      draft({ node_types: [type("scheduleTrigger"), type("discord")] }),
      draft({ trigger_kind: "webhook", node_types: [type("manualTrigger"), type("slack")] }),
      draft({ required_credentials: ["Slack", "Discord", "SMTP"], node_types: [type("scheduleTrigger"), type("slack"), type("emailSend")] }),
    ]);
    const parsed = parseDrafts(text, sent, restrictedPlatform);
    expect(parsed.droppedUnknownNodeTypes).toBe(1);
    expect(parsed.droppedPlatform).toBe(1);
    expect(parsed.dropped).toBe(2);
    expect(parsed.drafts.map((item) => item.required_credentials)).toEqual([["Slack"], ["Slack", "SMTP"]]);
    // The same output for n8n: nothing dropped for the platform, discord kept.
    const n8n = parseDrafts(text, sent, getPlatform("n8n"));
    expect(n8n.droppedPlatform).toBe(0);
    expect(n8n.droppedUnknownNodeTypes).toBe(0);
    expect(n8n.drafts).toHaveLength(4);
    expect(n8n.drafts[3]?.required_credentials).toEqual(["Slack", "Discord", "SMTP"]);
  });

  it("an unknown trigger kind is a schema drop, never droppedPlatform", () => {
    const parsed = parseDrafts(JSON.stringify([draft({ trigger_kind: "cron" })]), sent, restrictedPlatform);
    expect(parsed).toMatchObject({ dropped: 1, droppedPlatform: 0 });
  });

  it("analysis prompt: its system line, steps, credentials, limit lines and rules", () => {
    expect(analysisSystemPrompt(REPO_FILE_TAG_SIZING, restrictedPlatform).split("\n")[0]).toBe(
      "You are the analysis engine of Flow Motion for Restricto.",
    );
    const instructions = analysisInstructions(restrictedPlatform);
    expect(instructions).toContain(`Allowed node_types (use only these exact names): ${restrictedPlatform.steps.join(", ")}.`);
    expect(instructions).toContain("Allowed required_credentials: SMTP, Slack.");
    for (const line of capabilityLimitLines(restrictedPlatform)) expect(instructions).toContain(`\n${line}\n`);
    expect(instructions).toContain("\nRestricto rule A.\n");
    expect(instructions).not.toContain("<detected_services> lists the services this app already uses. Flow Motion");
    const built = buildAnalysisPrompt([], [], `repo_file_${"a".repeat(32)}`, restrictedPlatform);
    expect(built.prompt.startsWith(instructions)).toBe(true);
  });

  it("generation prompt: its system line, node reference, limit lines and rules", () => {
    expect(generationSystemPrompt(GOLDEN_TAG, restrictedPlatform).split("\n")[0]).toBe(
      "You are the flow generator of Flow Motion for Restricto.",
    );
    const built = buildGenerationPrompt({ ...GOLDEN_GENERATION_INPUT, platform: restrictedPlatform }, GOLDEN_TAG);
    expect(built.prompt).toContain(`<node_reference>\n${restrictedPlatform.generation.nodeReference}\n</node_reference>`);
    expect(built.prompt).not.toContain("n8n-nodes-base.discord");
    for (const line of capabilityLimitLines(restrictedPlatform)) expect(built.prompt).toContain(`\n${line}\n`);
    expect(built.prompt).toContain("\nRestricto generation rule.\n");
  });

  it("checkFlowSpec: F2 for a step outside its catalog; F1 above its step cap; n8n unchanged", () => {
    const outside = baseDraft();
    outside.nodes.push({ key: "chat", nodeType: type("discord"), label: "Chat", params: {} });
    outside.edges.push({ from: "shape", to: "chat" });
    const result = checkFlowSpec(outside, restrictedPlatform);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.errors).toContainEqual({ rule: "F2", nodeKey: "chat" });

    const long = baseDraft();
    for (let i = 0; i < 5; i += 1) {
      long.nodes.push({ key: `s${i}`, nodeType: type("set"), label: `S${i}`, params: { fields: [{ name: "greeting", value: "hello" }], keepOtherFields: true } });
      long.edges.push({ from: i === 0 ? "shape" : `s${i - 1}`, to: `s${i}` });
    }
    const capped = checkFlowSpec(long, restrictedPlatform);
    expect(capped.ok).toBe(false);
    if (!capped.ok) expect(capped.errors.map((error) => error.rule)).toEqual(["F1"]);
    expect(checkFlowSpec(long, getPlatform("n8n")).ok).toBe(true);
    expect(checkFlowSpec(long, null).ok).toBe(true);
    expect(checkFlowSpec(baseDraft(), restrictedPlatform).ok).toBe(true);
  });

  it("parseFlowSpecDraft passes the platform to checkFlowSpec (F2 feedback)", () => {
    const outside = baseDraft();
    outside.nodes.push({ key: "chat", nodeType: type("discord"), label: "Chat", params: {} });
    outside.edges.push({ from: "shape", to: "chat" });
    const parsed = parseFlowSpecDraft(JSON.stringify(outside), [], restrictedPlatform);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.feedback.map((entry) => entry.rule)).toContain("F2");
  });
});

describe("source rules (contract section 11 'Phase 5a' P2)", () => {
  const root = resolve(process.cwd());
  function files(dir: string): string[] {
    return readdirSync(dir).flatMap((entry) => {
      const full = join(dir, entry);
      if (statSync(full).isDirectory()) return files(full);
      return /\.(ts|tsx)$/.test(entry) && !/\.test\.tsx?$/.test(entry) ? [full] : [];
    });
  }
  const rel = (file: string) => relative(root, file).replace(/\\/g, "/");
  /** Every name imported (or re-exported) by a file, from any module. */
  function importedNames(text: string): string[] {
    const names: string[] = [];
    for (const match of text.matchAll(/(?:import|export)\s+(?:type\s+)?\{([^}]*)\}\s*from\s*["'][^"']+["']/g)) {
      for (const part of (match[1] ?? "").split(",")) {
        const name = part.trim().replace(/^type\s+/, "").split(/\s+as\s+/)[0]?.trim();
        if (name !== undefined && name !== "") names.push(name);
      }
    }
    return names;
  }
  const FORBIDDEN = [
    "compileFlow",
    "validateWorkflow",
    "assertExportSafe",
    "buildSetupGuide",
    "explainFlow",
    "buildNodeReference",
    "N8N_VERSION",
    "CATALOG_VERSION",
  ];
  const guarded = [
    ...files(join(root, "src", "lib", "jobs")),
    ...files(join(root, "src", "server")),
    ...files(join(root, "src", "app", "api")),
  ];

  it("the name matcher finds multi-line and aliased imports (negative fixtures)", () => {
    expect(importedNames('import {\n  compileFlow,\n  CompileError,\n} from "@/lib/compiler";')).toEqual(["compileFlow", "CompileError"]);
    expect(importedNames('import { validateWorkflow as v } from "@/lib/validator";')).toEqual(["validateWorkflow"]);
    expect(importedNames('export { explainFlow } from "@/lib/explain/flow";')).toEqual(["explainFlow"]);
  });

  it("jobs, server and API code reach the n8n modules only through @/lib/platforms", () => {
    expect(guarded.length).toBeGreaterThan(20);
    for (const file of guarded) {
      const names = importedNames(readFileSync(file, "utf8"));
      for (const name of FORBIDDEN) expect(names, `${rel(file)} imports ${name}`).not.toContain(name);
    }
  });

  it("src/lib/platforms imports nothing from server, features, next, or import-verified", () => {
    for (const file of files(join(root, "src", "lib", "platforms"))) {
      const text = readFileSync(file, "utf8");
      expect(text).not.toMatch(/from "@\/server\//);
      expect(text).not.toMatch(/from "@\/features\//);
      expect(text).not.toMatch(/from "next[/"]/);
      expect(text).not.toMatch(/import-verified/);
    }
  });

  it("no file or export under src/lib/platforms is named after a coming-soon platform (no stubs)", () => {
    for (const file of files(join(root, "src", "lib", "platforms"))) {
      expect(rel(file)).not.toMatch(/make|activepieces|zapier/i);
      const exports = [...readFileSync(file, "utf8").matchAll(/export\s+(?:const|function|class|type|interface)\s+(\w+)/g)].map(
        (match) => match[1] ?? "",
      );
      for (const name of exports) expect(name).not.toMatch(/make|activepieces|zapier/i);
    }
  });
});
