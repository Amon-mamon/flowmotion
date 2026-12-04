// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  ANALYSIS_MAX_OUTPUT_TOKENS,
  buildAnalysisPrompt,
  CATEGORY_DESCRIPTIONS,
  lenientHowItWorks,
  parseDrafts,
  SIZE_RULE,
} from "@/lib/analysis/prompt";
import { buildGenerationPrompt, type GenerationRecommendation } from "@/lib/generation/prompt";
import { toRecommendationDto, type RecommendationRow } from "@/server/db-rows";
import { AUTOMATION_CATEGORIES, type HowItWorks } from "@/schemas/recommendation";
import { n8nPlatform } from "@/lib/platforms/n8n";

/** Phase 3c draft rules (contract section 7, D-74; security.md section 4). */

/** A planted Anthropic-style key, built at runtime so the source holds no literal. */
const PLANTED = "sk-ant-" + "api03-" + "Q7".repeat(24);

const how: HowItWorks = {
  trigger: "Starts when a new order arrives.",
  steps: ["Receive the order.", "Write a short summary.", "Post it to Slack."],
  requirements: ["A Slack workspace"],
  benefit: "Your team hears about every order right away.",
};

const draft = (overrides: Record<string, unknown> = {}) => ({
  title: "Alert Slack on orders",
  description: "Post a Slack message for every new order webhook.",
  trigger_kind: "webhook",
  confidence: 0.8,
  source_files: ["src/orders.ts"],
  required_credentials: ["Slack"],
  risk_level: "low",
  node_types: ["n8n-nodes-base.webhook", "n8n-nodes-base.slack"],
  rationale: "The repository receives order webhooks.",
  ...overrides,
});

const sent = ["src/orders.ts"];
const parse = (...items: unknown[]) => parseDrafts(JSON.stringify(items), sent);

describe("parseDrafts: category, size_estimate, how_it_works", () => {
  it("valid values are kept", () => {
    const { drafts, howItWorksDropped } = parse(draft({ category: "notifications", size_estimate: "quick", how_it_works: how }));
    expect(drafts[0]).toMatchObject({ category: "notifications", size_estimate: "quick", how_it_works: how });
    expect(howItWorksDropped).toBe(0);
  });

  it("unknown category → other; missing category → other", () => {
    const { drafts } = parse(draft({ category: "Billing" }), draft({ category: 3 }), draft());
    expect(drafts.map((item) => item.category)).toEqual(["other", "other", "other"]);
  });

  it('size_estimate "huge" → null; missing → null', () => {
    const { drafts } = parse(draft({ size_estimate: "huge" }), draft());
    expect(drafts.map((item) => item.size_estimate)).toEqual([null, null]);
  });

  it("invalid how_it_works → null with the draft kept and counted", () => {
    const { drafts, dropped, howItWorksDropped } = parse(
      draft({ how_it_works: { ...how, steps: ["Only one step."] } }),
      draft({ how_it_works: { ...how, trigger: "=Starts now and forever" } }),
      draft({ how_it_works: { ...how, benefit: "Uses {{ $json.x }} for good" } }),
      draft({ how_it_works: { ...how, extra: "unknown key" } }),
      draft({ how_it_works: "a string" }),
      draft({ how_it_works: null }),
    );
    expect(dropped).toBe(0);
    expect(drafts).toHaveLength(6);
    expect(drafts.every((item) => item.how_it_works === null)).toBe(true);
    expect(howItWorksDropped).toBe(5);
  });

  it("how_it_works holding a planted secret → null (scanner), draft kept", () => {
    expect(lenientHowItWorks(how)).toEqual(how);
    for (const variant of [
      { ...how, trigger: `Starts with key ${PLANTED} set` },
      { ...how, steps: [...how.steps.slice(0, 2), `Send it with ${PLANTED}`] },
      { ...how, requirements: [`Key ${PLANTED}`] },
      { ...how, benefit: `Saves time thanks to ${PLANTED} here.` },
    ]) {
      expect(lenientHowItWorks(variant)).toBeNull();
    }
    const result = parse(draft({ how_it_works: { ...how, requirements: [`An API key like ${PLANTED}`] } }));
    expect(result.drafts).toHaveLength(1);
    expect(result.drafts[0]?.how_it_works).toBeNull();
    expect(result.howItWorksDropped).toBe(1);
    expect(JSON.stringify(result)).not.toContain(PLANTED);
  });
});

/**
 * A value only the config (unquoted NAME=VALUE) detectors catch: 20+
 * characters, high entropy, no provider prefix. Built at runtime.
 */
const CONFIG_ONLY = ["Xk9v", "Q2mL", "7pR4", "tY8w", "Zb3N", "c6Hd"].join("");

describe("scanModelText (Phase 3c review fixes B4, D-80)", () => {
  it("catches a config-only value inside a sentence; the code scan alone does not", async () => {
    const { scan } = await import("@/lib/security/secret-scanner");
    const { scanModelText } = await import("@/lib/analysis/model-text");
    const text = `Set STRIPE_SECRET=${CONFIG_ONLY} in n8n`;
    expect(scan("model-text.txt", text).findings).toHaveLength(0);
    expect(scanModelText(text)).toBe(true);
    expect(scanModelText(`Set STRIPE_SECRET: ${CONFIG_ONLY} in n8n`)).toBe(true);
    expect(scanModelText(`An API key such as ${PLANTED}`)).toBe(true);
    expect(scanModelText("Set the timer: every day at 9")).toBe(false);
    expect(scanModelText("Post the order total to Slack.")).toBe(false);
  });
});

describe("parseDrafts: secrets in model text (B4, D-80) and the howItWorksDropped count (B7, R3c-8)", () => {
  it("a how_it_works step with a config-only secret → how_it_works null, draft kept", () => {
    const result = parse(draft({ how_it_works: { ...how, steps: [`Set STRIPE_SECRET=${CONFIG_ONLY} in n8n`, ...how.steps.slice(1)] } }));
    expect(result.drafts).toHaveLength(1);
    expect(result.drafts[0]?.how_it_works).toBeNull();
    expect(result.howItWorksDropped).toBe(1);
    expect(JSON.stringify(result)).not.toContain(CONFIG_ONLY);
  });

  it.each(["title", "description", "rationale"])("the same text in %s → the whole draft dropped (droppedSecret 1)", (field) => {
    const text = field === "title" ? `STRIPE_SECRET=${CONFIG_ONLY}` : `Set STRIPE_SECRET=${CONFIG_ONLY} in n8n`;
    const result = parse(draft({ [field]: text, how_it_works: how }), draft({ title: "Clean draft here", how_it_works: how }));
    expect(result.drafts).toHaveLength(1);
    expect(result.drafts[0]?.title).toBe("Clean draft here");
    expect(result).toMatchObject({ dropped: 1, droppedSecret: 1, howItWorksDropped: 0 });
    expect(JSON.stringify(result)).not.toContain(CONFIG_ONLY);
  });

  it("a clean draft is kept with droppedSecret 0", () => {
    expect(parse(draft({ how_it_works: how }))).toMatchObject({ dropped: 0, droppedSecret: 0 });
  });

  it("the secret scan runs before the MAX_DRAFTS cut", () => {
    const items = [
      draft({ confidence: 0.99, description: `Set STRIPE_SECRET=${CONFIG_ONLY} in n8n` }),
      ...Array.from({ length: 8 }, (_, i) => draft({ title: `Clean draft ${i}`, confidence: 0.5 })),
    ];
    const result = parse(...items);
    expect(result.drafts).toHaveLength(8);
    expect(result).toMatchObject({ droppedSecret: 1, droppedOverCap: 0 });
  });

  it("9 valid drafts, the dropped-over-cap one had a broken how_it_works → howItWorksDropped 0, droppedOverCap 1", () => {
    const items = [
      ...Array.from({ length: 8 }, (_, i) => draft({ title: `Kept draft ${i}`, confidence: 0.9, how_it_works: how })),
      draft({ title: "Lowest draft", confidence: 0.1, how_it_works: { ...how, steps: ["https://evil.example"] } }),
    ];
    const result = parse(...items);
    expect(result.drafts.map((item) => item.title)).not.toContain("Lowest draft");
    expect(result).toMatchObject({ howItWorksDropped: 0, droppedOverCap: 1 });
  });
});

describe("analysis prompt (Phase 3c)", () => {
  const { prompt } = buildAnalysisPrompt([], []);

  it("lists the 9 category ids with their descriptions and the size rule", () => {
    for (const id of AUTOMATION_CATEGORIES) expect(prompt).toContain(`- ${id}: ${CATEGORY_DESCRIPTIONS[id]}`);
    expect(prompt).toContain(SIZE_RULE);
    expect(prompt).toContain(
      "quick: 2-3 steps and one service; standard: 4-7 steps, two services, or one branch; advanced: 8 or more steps, three or more services, or two or more branches",
    );
    expect(prompt).toContain("how_it_works explains for a non-technical reader");
    expect(prompt).toContain("description is one or two sentences.");
  });

  it("ANALYSIS_MAX_OUTPUT_TOKENS is 12,000", () => {
    expect(ANALYSIS_MAX_OUTPUT_TOKENS).toBe(12_000);
  });
});

describe("generation prompt carries category and how_it_works when not null", () => {
  const rec: GenerationRecommendation = {
    title: "Alert Slack on orders",
    description: "Post to Slack.",
    trigger_kind: "webhook",
    node_types: ["n8n-nodes-base.webhook"],
    required_credentials: ["Slack"],
    rationale: "Orders arrive by webhook.",
    source_files: [],
  };
  const block = (value: GenerationRecommendation) => {
    const { prompt } = buildGenerationPrompt({ recommendation: value, signals: [], snippets: [], feedback: [], platform: n8nPlatform });
    const match = /<recommendation>\n([\s\S]*?)\n<\/recommendation>/.exec(prompt);
    return JSON.parse(match?.[1] ?? "{}") as Record<string, unknown>;
  };

  it("present", () => {
    expect(block({ ...rec, category: "notifications", how_it_works: how })).toMatchObject({ category: "notifications", how_it_works: how });
  });

  it("absent when null or missing", () => {
    expect(block({ ...rec, category: null, how_it_works: null })).not.toHaveProperty("category");
    expect(block(rec)).not.toHaveProperty("how_it_works");
  });
});

describe("DTO mapping (src/server/db-rows.ts)", () => {
  const row: RecommendationRow = {
    id: "e0000000-0000-4000-8000-000000000001",
    analysis_id: "44444444-4444-4444-8444-444444444441",
    title: "T",
    description: "Description here.",
    trigger_kind: "webhook",
    confidence: 0.5,
    source_files: [],
    required_credentials: [],
    risk_level: "low",
    node_types: [],
    rationale: "Rationale here.",
    estimated_tokens: 4000,
    status: "new",
  };

  it("a legacy row (three nulls) → other / null / null", () => {
    expect(toRecommendationDto({ ...row, category: null, size_estimate: null, how_it_works: null })).toMatchObject({
      category: "other",
      sizeEstimate: null,
      howItWorks: null,
    });
    expect(toRecommendationDto(row)).toMatchObject({ category: "other", sizeEstimate: null, howItWorks: null });
  });

  it("stored values map; a stored how_it_works that fails the schema → null", () => {
    expect(toRecommendationDto({ ...row, category: "reports", size_estimate: "advanced", how_it_works: how })).toMatchObject({
      category: "reports",
      sizeEstimate: "advanced",
      howItWorks: how,
    });
    expect(toRecommendationDto({ ...row, how_it_works: { ...how, steps: [] } }).howItWorks).toBeNull();
    expect(toRecommendationDto({ ...row, how_it_works: { ...how, trigger: "=Starts with an expression" } }).howItWorks).toBeNull();
    expect(toRecommendationDto({ ...row, category: "billing", size_estimate: "huge" })).toMatchObject({
      category: "other",
      sizeEstimate: null,
    });
  });
});
