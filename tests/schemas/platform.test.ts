// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { analysisSchema } from "@/schemas/analysis";
import { flowDetailSchema } from "@/schemas/flow";
import {
  isLivePlatform,
  LIVE_PLATFORM_IDS,
  PLATFORM_IDS,
  PLATFORM_LABELS,
  platformIdSchema,
} from "@/schemas/platform";
import { projectAnalysisSummarySchema } from "@/schemas/project";

describe("platform ids (Phase 5a P1)", () => {
  it("lists the four platforms in picker order", () => {
    expect(PLATFORM_IDS).toEqual(["n8n", "make", "activepieces", "zapier"]);
  });

  it("has n8n as the only live platform", () => {
    expect(LIVE_PLATFORM_IDS).toEqual(["n8n"]);
    expect(PLATFORM_IDS.filter(isLivePlatform)).toEqual(["n8n"]);
  });

  it("labels every platform exactly", () => {
    expect(PLATFORM_LABELS).toEqual({ n8n: "n8n", make: "Make", activepieces: "Activepieces", zapier: "Zapier" });
    expect(Object.keys(PLATFORM_LABELS)).toEqual([...PLATFORM_IDS]);
  });

  it("rejects unknown ids and other casing", () => {
    expect(platformIdSchema.safeParse("n8n").success).toBe(true);
    for (const bad of ["N8N", "Make", "ifttt", "", null, 1, undefined]) {
      expect(platformIdSchema.safeParse(bad).success).toBe(false);
    }
  });

  it("is pure data with no src/lib imports (client-safe)", () => {
    const source = readFileSync(join(process.cwd(), "src/schemas/platform.ts"), "utf8");
    const imports = source.match(/from\s+"[^"]+"/g) ?? [];
    expect(imports).toEqual(['from "zod"']);
  });
});

describe("platform fields after B9 (Phase 5a, D-126)", () => {
  it("FlowDetail carries platform; Analysis and the project analysis summary do not", () => {
    expect(flowDetailSchema.shape.platform).toBeDefined();
    expect("platform" in analysisSchema.shape).toBe(false);
    expect("platform" in projectAnalysisSummarySchema.shape).toBe(false);
  });

  it("parses a project analysis summary without platform", () => {
    const base = {
      id: "00000000-0000-4000-8000-000000000001",
      status: "done",
      commitSha: null,
      errorCode: null,
      startedAt: null,
      finishedAt: null,
      recommendationCount: 0,
    };
    expect(projectAnalysisSummarySchema.safeParse(base).success).toBe(true);
  });
});
