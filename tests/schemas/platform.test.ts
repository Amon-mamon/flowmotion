// @vitest-environment node
import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, it } from "vitest";

import { analysisSchema } from "@/schemas/analysis";
import { flowDetailSchema } from "@/schemas/flow";
import {
  analyzeBodySchema,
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

describe("analyzeBodySchema", () => {
  it("accepts every known platform, including coming-soon ones (liveness is a route rule)", () => {
    for (const platform of PLATFORM_IDS) {
      expect(analyzeBodySchema.parse({ platform })).toEqual({ platform });
    }
  });

  it("rejects a missing, unknown, or non-string platform", () => {
    for (const body of [{}, { platform: "ifttt" }, { platform: 1 }, { platform: null }, null, "n8n", []]) {
      expect(analyzeBodySchema.safeParse(body).success).toBe(false);
    }
  });

  it("is strict: any other key is refused", () => {
    expect(analyzeBodySchema.safeParse({ platform: "n8n", branch: "main" }).success).toBe(false);
  });
});

describe("DTOs carry platform (Phase 5a)", () => {
  it("requires platform on Analysis, project analysis summary, and FlowDetail", () => {
    expect(analysisSchema.shape.platform).toBeDefined();
    expect(projectAnalysisSummarySchema.shape.platform).toBeDefined();
    expect(flowDetailSchema.shape.platform).toBeDefined();
  });

  it("refuses a project analysis summary without platform or with an unknown one", () => {
    const base = {
      id: "00000000-0000-4000-8000-000000000001",
      status: "done",
      commitSha: null,
      errorCode: null,
      startedAt: null,
      finishedAt: null,
      recommendationCount: 0,
    };
    expect(projectAnalysisSummarySchema.safeParse({ ...base, platform: "make" }).success).toBe(true);
    expect(projectAnalysisSummarySchema.safeParse(base).success).toBe(false);
    expect(projectAnalysisSummarySchema.safeParse({ ...base, platform: "ifttt" }).success).toBe(false);
  });
});
