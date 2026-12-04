// @vitest-environment node
/**
 * Phase 5a B7 "n8n parity" (D-120): the n8n platform is an adapter with zero
 * behaviour change. Compiled files equal the goldens byte for byte, every
 * check equals the direct call, and the analysis and generation prompts equal
 * goldens captured from the pre-5a code before the refactor.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { buildAnalysisPrompt, FILE_BUDGET_CHARS } from "@/lib/analysis/prompt";
import { compileFlow } from "@/lib/compiler";
import { explainFlow } from "@/lib/explain/flow";
import { buildGenerationPrompt, staticPromptPart } from "@/lib/generation/prompt";
import { CATALOG_VERSION, N8N_VERSION } from "@/lib/n8n-catalog/version";
import { getPlatform } from "@/lib/platforms";
import { buildSetupGuide } from "@/lib/setup-guides/build";
import { SETUP_GUIDES_VERSION } from "@/lib/setup-guides/version";
import { SIMULATOR_VERSION } from "@/lib/simulator/version";
import { assertExportSafe, validateWorkflow } from "@/lib/validator";
import { setupGuideSchema } from "@/schemas/services";

import { goldenPath, loadSpec, SPEC_NAMES } from "../flow/helpers";
import { GOLDEN_FILES, GOLDEN_GENERATION_INPUT, GOLDEN_SIGNALS, GOLDEN_TAG } from "./prompt-inputs";

const n8n = getPlatform("n8n");
const golden = (name: string) => readFileSync(join(__dirname, "goldens", name), "utf8");

function thrown(work: () => void): string | null {
  try {
    work();
    return null;
  } catch (error) {
    return error instanceof Error ? `${error.name}:${error.message}` : "unknown";
  }
}

describe("n8n platform: compiled output and checks (byte-identical)", () => {
  it("has conformance specs to compare", () => {
    expect(SPEC_NAMES.length).toBeGreaterThanOrEqual(5);
  });

  it.each(SPEC_NAMES)("%s: compile + serialize equals the golden byte for byte", (name) => {
    const spec = loadSpec(name);
    const { file, checklist } = n8n.compile(spec);
    if (!n8n.export.fileAvailable) throw new Error("n8n must export a file");
    expect(n8n.export.serialize(file)).toBe(readFileSync(goldenPath(name), "utf8"));
    const direct = compileFlow(spec);
    expect(file).toEqual(direct.workflow);
    expect(checklist).toEqual(direct.checklist);
  });

  it.each(SPEC_NAMES)("%s: validator, export safety, explanation and setup guide equal the direct calls", (name) => {
    const spec = loadSpec(name);
    const direct = compileFlow(spec);
    const { file, checklist } = n8n.compile(spec);
    expect(n8n.validate(file, checklist)).toEqual(validateWorkflow(direct.workflow, direct.checklist));
    expect(thrown(() => n8n.assertExportSafe(file))).toBe(thrown(() => assertExportSafe(direct.workflow)));
    const explanation = n8n.explain(spec, checklist);
    expect(explanation).toEqual(explainFlow(spec, direct.checklist));
    const input = { flowId: "f1000000-0000-4000-8000-000000000001", spec, checklist, explanation, detected: [] };
    const guide = n8n.buildSetupGuide(input);
    expect(guide).toEqual(buildSetupGuide(input));
    expect(setupGuideSchema.safeParse(guide).success).toBe(true);
  });

  it("explanation credential sentences still say 'in n8n'", () => {
    for (const name of SPEC_NAMES) {
      const spec = loadSpec(name);
      const { checklist } = n8n.compile(spec);
      for (const need of n8n.explain(spec, checklist).needs.filter((item) => item.kind === "credential")) {
        expect(need.detail).toMatch(/^Connect your .+ account in n8n( on: .+)?\.$/);
      }
    }
  });

  it("export info and versions are today's n8n values", () => {
    expect(n8n.export).toMatchObject({
      fileAvailable: true,
      extension: ".n8n.json",
      contentType: "application/json; charset=utf-8",
    });
    expect(n8n.versions).toEqual({ platformVersion: N8N_VERSION, catalogVersion: CATALOG_VERSION });
  });
});

describe("n8n prompts equal the pre-5a goldens", () => {
  it("analysis system prompt and prompt", () => {
    const built = buildAnalysisPrompt(GOLDEN_SIGNALS, GOLDEN_FILES, GOLDEN_TAG, n8n);
    expect(built.system).toBe(golden("n8n-analysis.system.txt"));
    expect(built.prompt).toBe(golden("n8n-analysis.prompt.txt"));
    // The default platform is n8n, so older call sites build the same bytes.
    expect(buildAnalysisPrompt(GOLDEN_SIGNALS, GOLDEN_FILES, GOLDEN_TAG).prompt).toBe(built.prompt);
  });

  it("generation system prompt and prompt (with and without feedback and services)", () => {
    const built = buildGenerationPrompt({ ...GOLDEN_GENERATION_INPUT, platform: n8n }, GOLDEN_TAG);
    expect(built.system).toBe(golden("n8n-generation.system.txt"));
    expect(built.prompt).toBe(golden("n8n-generation.prompt.txt"));
    const first = buildGenerationPrompt({ ...GOLDEN_GENERATION_INPUT, services: [], feedback: [], platform: n8n }, GOLDEN_TAG);
    expect(first.prompt).toBe(golden("n8n-generation-first.prompt.txt"));
    expect(built.prompt.startsWith(staticPromptPart(n8n))).toBe(true);
  });
});

describe("pinned values (Phase 5a changes none of them)", () => {
  it("FILE_BUDGET_CHARS, CATALOG_VERSION, SETUP_GUIDES_VERSION, SIMULATOR_VERSION", () => {
    expect(FILE_BUDGET_CHARS).toBe(306_501);
    expect(CATALOG_VERSION).toBe("2.49.5+fm2");
    expect(N8N_VERSION).toBe("2.49.5");
    expect(SETUP_GUIDES_VERSION).toBe("1");
    expect(SIMULATOR_VERSION).toBe("1");
  });
});
