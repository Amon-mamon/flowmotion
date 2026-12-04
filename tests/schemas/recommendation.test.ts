// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  AUTOMATION_CATEGORIES,
  AUTOMATION_SIZES,
  automationCategorySchema,
  automationSizeSchema,
  howItWorksSchema,
  isInPlatformOrder,
  recommendationDraftSchema,
  recommendationFlowListSchema,
  recommendationFlowSchema,
  recommendationSchema,
  recommendationsResponseSchema,
  type HowItWorks,
  type Recommendation,
} from "@/schemas/recommendation";

const ID = (n: number) => `00000000-0000-4000-8000-00000000000${n}`;

const how: HowItWorks = {
  trigger: "Every morning at 8 a.m.",
  steps: ["Find orders still unpaid.", "Write a short reminder.", "Email each customer."],
  requirements: ["An email account"],
  benefit: "Customers pay sooner without anyone chasing them.",
};

const baseDraft = {
  title: "Unpaid order reminder",
  description: "Emails customers whose orders are still unpaid.",
  trigger_kind: "schedule",
  confidence: 0.8,
  source_files: ["src/orders.ts"],
  required_credentials: ["SMTP"],
  risk_level: "low",
  node_types: ["n8n-nodes-base.scheduleTrigger"],
  rationale: "Orders have a paid flag and an email.",
};

describe("Phase 3c enums (contract section 6, D-72, D-73)", () => {
  it("categories are the 9 ids in display order", () => {
    expect(AUTOMATION_CATEGORIES).toEqual([
      "reminders",
      "notifications",
      "reports",
      "customer_emails",
      "data_sync",
      "monitoring",
      "approvals",
      "integrations",
      "other",
    ]);
    expect(automationCategorySchema.safeParse("other").success).toBe(true);
    expect(automationCategorySchema.safeParse("Reminders").success).toBe(false);
  });

  it("sizes are quick, standard, advanced", () => {
    expect(AUTOMATION_SIZES).toEqual(["quick", "standard", "advanced"]);
    expect(automationSizeSchema.safeParse("huge").success).toBe(false);
  });
});

describe("HowItWorks (contract section 6)", () => {
  it("accepts a valid object and trims strings", () => {
    const parsed = howItWorksSchema.parse({ ...how, trigger: "  Every morning at 8 a.m.  " });
    expect(parsed.trigger).toBe("Every morning at 8 a.m.");
  });

  it("is strict: unknown keys fail", () => {
    expect(howItWorksSchema.safeParse({ ...how, extra: "x" }).success).toBe(false);
  });

  it("enforces counts and lengths", () => {
    expect(howItWorksSchema.safeParse({ ...how, steps: how.steps.slice(0, 2) }).success).toBe(false);
    expect(howItWorksSchema.safeParse({ ...how, steps: Array.from({ length: 9 }, () => "A step here.") }).success).toBe(false);
    expect(howItWorksSchema.safeParse({ ...how, steps: Array.from({ length: 8 }, () => "A step here.") }).success).toBe(true);
    expect(howItWorksSchema.safeParse({ ...how, requirements: [] }).success).toBe(true);
    expect(howItWorksSchema.safeParse({ ...how, requirements: Array.from({ length: 7 }, () => "An account") }).success).toBe(false);
    expect(howItWorksSchema.safeParse({ ...how, trigger: "short" }).success).toBe(false);
    expect(howItWorksSchema.safeParse({ ...how, trigger: "x".repeat(161) }).success).toBe(false);
    expect(howItWorksSchema.safeParse({ ...how, steps: [...how.steps.slice(0, 2), "x".repeat(161)] }).success).toBe(false);
    expect(howItWorksSchema.safeParse({ ...how, requirements: ["ab"] }).success).toBe(false);
    expect(howItWorksSchema.safeParse({ ...how, requirements: ["x".repeat(101)] }).success).toBe(false);
    expect(howItWorksSchema.safeParse({ ...how, benefit: "x".repeat(241) }).success).toBe(false);
  });

  it("rejects control characters, line breaks, a leading = and {{", () => {
    expect(howItWorksSchema.safeParse({ ...how, benefit: "Line one\nline two here" }).success).toBe(false);
    expect(howItWorksSchema.safeParse({ ...how, benefit: "Tab\tseparated benefit" }).success).toBe(false);
    expect(howItWorksSchema.safeParse({ ...how, trigger: "=Every morning at 8" }).success).toBe(false);
    expect(howItWorksSchema.safeParse({ ...how, trigger: "  =Every morning at 8" }).success).toBe(false);
    expect(howItWorksSchema.safeParse({ ...how, steps: ["Read {{ $json.x }} now", ...how.steps.slice(1)] }).success).toBe(false);
    expect(howItWorksSchema.safeParse({ ...how, benefit: "Saves time; a = b is fine here." }).success).toBe(true);
  });

  // Phase 3c review fixes B3 (S3c-4, D-79): no link, host, or invisible / bidi character.
  it.each([
    ["https://x", "Open https://x to start"],
    ["HTTP://x", "Open HTTP://x to start"],
    ["www.example", "Visit www.example for setup"],
    ["slack-setup.example.com", "Finish setup at slack-setup.example.com today"],
    ["help@acme.io", "Write to help@acme.io for access"],
    ["C:\\x", "Copy the file to C:\\x first"],
    ["U+200B", "Zero\u200Bwidth space here"],
    ["U+202E", "Right\u202Eto left override"],
    ["U+2066", "Left\u2066to right isolate"],
    ["U+2028", "Line\u2028separator here"],
    ["U+FEFF", "Byte\uFEFForder mark here"],
    ["leading U+FEFF (before trim)", "\uFEFFByte order mark first"],
  ])("rejects %s", (_name, text) => {
    expect(howItWorksSchema.safeParse({ ...how, steps: [text, ...how.steps.slice(1)] }).success).toBe(false);
  });

  it.each(["Uses Next.js and Node.js", "Sends a summary at 9.30 every day"])("accepts %s", (text) => {
    expect(howItWorksSchema.safeParse({ ...how, steps: [text, ...how.steps.slice(1)] }).success).toBe(true);
  });
});

describe("RecommendationDraft Phase 3c fields (contract section 7, D-74)", () => {
  it("missing fields never drop the draft: other / null / null", () => {
    const parsed = recommendationDraftSchema.parse(baseDraft);
    expect(parsed.category).toBe("other");
    expect(parsed.size_estimate).toBeNull();
    expect(parsed.how_it_works).toBeNull();
  });

  it("valid fields are kept", () => {
    const parsed = recommendationDraftSchema.parse({ ...baseDraft, category: "reminders", size_estimate: "quick", how_it_works: how });
    expect(parsed.category).toBe("reminders");
    expect(parsed.size_estimate).toBe("quick");
    expect(parsed.how_it_works).toEqual(how);
  });

  it("invalid fields become other / null without dropping the draft", () => {
    const parsed = recommendationDraftSchema.parse({
      ...baseDraft,
      category: "Billing",
      size_estimate: "medium",
      how_it_works: { ...how, steps: ["{{ x }} step"] },
    });
    expect(parsed.category).toBe("other");
    expect(parsed.size_estimate).toBeNull();
    expect(parsed.how_it_works).toBeNull();
    expect(recommendationDraftSchema.parse({ ...baseDraft, how_it_works: "text" }).how_it_works).toBeNull();
  });
});

describe("Recommendation DTO Phase 3c fields (contract section 6)", () => {
  const dto: Recommendation = {
    id: ID(1),
    analysisId: ID(2),
    title: "Unpaid order reminder",
    description: "Emails customers whose orders are still unpaid.",
    triggerKind: "schedule",
    confidence: 0.8,
    sourceFiles: ["src/orders.ts"],
    requiredCredentials: ["SMTP"],
    riskLevel: "low",
    nodeTypes: ["n8n-nodes-base.scheduleTrigger"],
    rationale: "Orders have a paid flag and an email.",
    estimatedTokens: 0,
    status: "new",
    readiness: { level: "ready", usesExisting: [], extraSetup: [], newServices: [] },
    flowId: null,
    category: "reminders",
    sizeEstimate: "quick",
    howItWorks: how,
    platformSupport: [
      { platform: "n8n", supported: true, reason: null },
      { platform: "make", supported: false, reason: "Coming soon" },
      { platform: "activepieces", supported: false, reason: "Coming soon" },
      { platform: "zapier", supported: false, reason: "Coming soon" },
    ],
    flows: [],
  };

  it("accepts full and legacy shapes", () => {
    expect(recommendationSchema.safeParse(dto).success).toBe(true);
    expect(recommendationSchema.safeParse({ ...dto, category: "other", sizeEstimate: null, howItWorks: null }).success).toBe(true);
    expect(recommendationsResponseSchema.safeParse({ analysisId: ID(2), recommendations: [dto] }).success).toBe(true);
  });

  it("rejects unknown values and missing fields", () => {
    expect(recommendationSchema.safeParse({ ...dto, category: "billing" }).success).toBe(false);
    expect(recommendationSchema.safeParse({ ...dto, category: null }).success).toBe(false);
    expect(recommendationSchema.safeParse({ ...dto, sizeEstimate: "huge" }).success).toBe(false);
    expect(recommendationSchema.safeParse({ ...dto, howItWorks: { ...how, extra: 1 } }).success).toBe(false);
    expect(recommendationSchema.safeParse({ ...dto, howItWorks: undefined }).success).toBe(false);
  });
});

describe("Recommendation.flows (Phase 5a, D-133, contract section 11 'Phase 5a' B6b)", () => {
  const entry = { platform: "n8n", flowId: ID(3), status: "ready" } as const;

  it("accepts [] and one live entry; the DTO requires flows", () => {
    expect(recommendationFlowListSchema.safeParse([]).success).toBe(true);
    expect(recommendationFlowListSchema.safeParse([entry]).success).toBe(true);
    for (const status of ["generating", "ready", "failed"]) {
      expect(recommendationFlowSchema.safeParse({ ...entry, status }).success).toBe(true);
    }
  });

  it("refuses duplicates, a non-live platform, an unknown status, a bad id and extra keys", () => {
    expect(recommendationFlowListSchema.safeParse([entry, { ...entry, flowId: ID(4) }]).success).toBe(false);
    expect(recommendationFlowSchema.safeParse({ ...entry, platform: "make" }).success).toBe(false);
    expect(recommendationFlowListSchema.safeParse([{ ...entry, platform: "zapier" }]).success).toBe(false);
    expect(recommendationFlowSchema.safeParse({ ...entry, platform: "bogus" }).success).toBe(false);
    expect(recommendationFlowSchema.safeParse({ ...entry, status: "queued" }).success).toBe(false);
    expect(recommendationFlowSchema.safeParse({ ...entry, flowId: "x" }).success).toBe(false);
    expect(recommendationFlowSchema.safeParse({ ...entry, extra: 1 }).success).toBe(false);
  });

  it("order check: strictly PLATFORM_IDS order, no duplicates (reachable for real once a second platform is live)", () => {
    expect(isInPlatformOrder([])).toBe(true);
    expect(isInPlatformOrder([{ platform: "n8n" }, { platform: "make" }, { platform: "zapier" }])).toBe(true);
    expect(isInPlatformOrder([{ platform: "make" }, { platform: "n8n" }])).toBe(false);
    expect(isInPlatformOrder([{ platform: "n8n" }, { platform: "n8n" }])).toBe(false);
    expect(recommendationFlowListSchema.safeParse([entry, entry]).success).toBe(false);
  });
});
