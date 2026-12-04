// @vitest-environment node
import { describe, expect, it } from "vitest";

import { CREDENTIAL_NAMES } from "@/lib/n8n-catalog/allowlist";
import { analysisSchema, SIGNAL_KINDS } from "@/schemas/analysis";
import { credentialNameSchema as recommendationCredentialNameSchema } from "@/schemas/recommendation";
import {
  credentialNameSchema,
  detectedServiceSchema,
  detectedServicesSchema,
  isAllowedSetupGuideUrl,
  SERVICE_PROVIDERS,
  SETUP_GUIDE_LINK_HOSTS,
  serviceProviderSchema,
  serviceReadinessSchema,
  setupGuideLinkSchema,
  setupGuideSchema,
  setupGuideSectionSchema,
  setupGuideStepSchema,
  type SetupGuide,
  type SetupGuideSection,
} from "@/schemas/services";

describe("Phase 3d enums (contract section 6)", () => {
  it("credential names follow CREDENTIAL_NAMES and are shared with recommendation.ts", () => {
    expect(credentialNameSchema.options).toEqual([...CREDENTIAL_NAMES]);
    expect(recommendationCredentialNameSchema).toBe(credentialNameSchema);
    expect(credentialNameSchema.safeParse("Stripe").success).toBe(false);
  });

  it("providers", () => {
    expect(SERVICE_PROVIDERS).toEqual(["resend", "sendgrid", "postmark", "supabase"]);
    expect(serviceProviderSchema.safeParse("twilio").success).toBe(false);
  });

  it("SIGNAL_KINDS gains dependency last", () => {
    expect(SIGNAL_KINDS[SIGNAL_KINDS.length - 1]).toBe("dependency");
    expect(SIGNAL_KINDS).toHaveLength(9);
  });

  it("allowed link hosts are exactly the 12 of G5", () => {
    expect(SETUP_GUIDE_LINK_HOSTS).toHaveLength(12);
    expect(new Set(SETUP_GUIDE_LINK_HOSTS).size).toBe(12);
  });
});

describe("DetectedService", () => {
  const smtp = { credential: "SMTP", provider: "resend", pasteReady: true, evidence: ["resend", "RESEND_API_KEY"] };

  it("accepts a valid entry and enforces evidence bounds", () => {
    expect(detectedServiceSchema.safeParse(smtp).success).toBe(true);
    expect(detectedServiceSchema.safeParse({ ...smtp, evidence: [] }).success).toBe(false);
    expect(detectedServiceSchema.safeParse({ ...smtp, evidence: ["a", "b", "c", "d", "e", "f"] }).success).toBe(false);
    expect(detectedServiceSchema.safeParse({ ...smtp, evidence: ["x".repeat(121)] }).success).toBe(false);
    expect(detectedServiceSchema.safeParse({ ...smtp, credential: "Stripe" }).success).toBe(false);
  });

  it("the list is unique and in CREDENTIAL_NAMES order", () => {
    const slack = { credential: "Slack", provider: null, pasteReady: false, evidence: ["SLACK_WEBHOOK_URL"] };
    expect(detectedServicesSchema.safeParse([smtp, slack]).success).toBe(true);
    expect(detectedServicesSchema.safeParse([slack, smtp]).success).toBe(false);
    expect(detectedServicesSchema.safeParse([smtp, smtp]).success).toBe(false);
    expect(detectedServicesSchema.safeParse([]).success).toBe(true);
  });
});

describe("ServiceReadiness refine", () => {
  const ready = { level: "ready", usesExisting: ["SMTP", "Postgres"], extraSetup: [], newServices: [] };

  it("accepts consistent shapes", () => {
    expect(serviceReadinessSchema.safeParse(ready).success).toBe(true);
    expect(serviceReadinessSchema.safeParse({ level: "ready", usesExisting: [], extraSetup: [], newServices: [] }).success).toBe(true);
    expect(
      serviceReadinessSchema.safeParse({ level: "needs_setup", usesExisting: ["SMTP"], extraSetup: ["Google"], newServices: ["Slack"] })
        .success,
    ).toBe(true);
  });

  it("rejects a wrong level", () => {
    expect(serviceReadinessSchema.safeParse({ ...ready, level: "needs_setup" }).success).toBe(false);
    expect(serviceReadinessSchema.safeParse({ ...ready, newServices: ["Slack"] }).success).toBe(false);
    expect(serviceReadinessSchema.safeParse({ ...ready, extraSetup: ["Google"] }).success).toBe(false);
  });

  it("rejects overlapping lists, duplicates, wrong order and unknown names", () => {
    expect(
      serviceReadinessSchema.safeParse({ level: "needs_setup", usesExisting: ["Slack"], extraSetup: [], newServices: ["Slack"] }).success,
    ).toBe(false);
    expect(serviceReadinessSchema.safeParse({ ...ready, usesExisting: ["SMTP", "SMTP"] }).success).toBe(false);
    expect(serviceReadinessSchema.safeParse({ ...ready, usesExisting: ["Postgres", "SMTP"] }).success).toBe(false);
    expect(serviceReadinessSchema.safeParse({ ...ready, usesExisting: ["Stripe"] }).success).toBe(false);
  });
});

describe("SetupGuideLink (G5 host check)", () => {
  it("accepts https on every allowed host", () => {
    for (const host of SETUP_GUIDE_LINK_HOSTS) {
      expect(setupGuideLinkSchema.safeParse({ label: "Docs", url: `https://${host}/path?q=1#x` }).success).toBe(true);
      expect(isAllowedSetupGuideUrl(`https://${host}`)).toBe(true);
    }
  });

  it.each([
    "http://docs.n8n.io/",
    "https://example.com/",
    "https://docs.n8n.io.evil.test/",
    "https://evil.test/docs.n8n.io",
    "https://user@docs.n8n.io/",
    "https://user:pw@docs.n8n.io/",
    "https://docs.n8n.io:8443/",
    "https://docs.n8n.io:443/",
    "https://DOCS.n8n.io/",
    "https://sub.github.com/",
    "javascript:alert(1)",
    "//docs.n8n.io/",
    "https://docs.n8n.io\\@evil.test/",
    "https://docs.n8n.io /",
    "",
  ])("rejects %s", (url) => {
    expect(setupGuideLinkSchema.safeParse({ label: "Docs", url }).success).toBe(false);
  });

  it("label caps", () => {
    const url = "https://docs.n8n.io/";
    expect(setupGuideLinkSchema.safeParse({ label: "", url }).success).toBe(false);
    expect(setupGuideLinkSchema.safeParse({ label: "x".repeat(81), url }).success).toBe(false);
  });
});

describe("SetupGuideStep and SetupGuideSection", () => {
  it("step id pattern, text caps and no links", () => {
    expect(setupGuideStepSchema.safeParse({ id: "import:1", text: "Open n8n.", copy: null }).success).toBe(true);
    expect(setupGuideStepSchema.safeParse({ id: "placeholder:YOUR_SLACK_CHANNEL", text: "Channel.", copy: "YOUR_SLACK_CHANNEL" }).success).toBe(
      true,
    );
    expect(setupGuideStepSchema.safeParse({ id: "bad id", text: "x", copy: null }).success).toBe(false);
    expect(setupGuideStepSchema.safeParse({ id: "a".repeat(81), text: "x", copy: null }).success).toBe(false);
    expect(setupGuideStepSchema.safeParse({ id: "a", text: "", copy: null }).success).toBe(false);
    expect(setupGuideStepSchema.safeParse({ id: "a", text: "x".repeat(601), copy: null }).success).toBe(false);
    expect(setupGuideStepSchema.safeParse({ id: "a", text: "Go to https://evil.test", copy: null }).success).toBe(false);
    expect(setupGuideStepSchema.safeParse({ id: "a", text: "line\nbreak", copy: null }).success).toBe(false);
    expect(setupGuideStepSchema.safeParse({ id: "a", text: "x", copy: "" }).success).toBe(false);
    expect(setupGuideStepSchema.safeParse({ id: "a", text: "x", copy: "y".repeat(201) }).success).toBe(false);
  });

  it("section caps", () => {
    expect(setupGuideSectionSchema.safeParse(importSection).success).toBe(true);
    expect(setupGuideSectionSchema.safeParse(slackSection).success).toBe(true);
    expect(setupGuideSectionSchema.safeParse({ ...importSection, kind: "billing" }).success).toBe(false);
    expect(setupGuideSectionSchema.safeParse({ ...importSection, steps: [] }).success).toBe(false);
    expect(setupGuideSectionSchema.safeParse({ ...importSection, id: "a".repeat(61) }).success).toBe(false);
    expect(setupGuideSectionSchema.safeParse({ ...importSection, title: "x".repeat(81) }).success).toBe(false);
    expect(setupGuideSectionSchema.safeParse({ ...importSection, intro: "See http://x.test" }).success).toBe(false);
    expect(setupGuideSectionSchema.safeParse({ ...slackSection, status: "maybe" }).success).toBe(false);
    expect(setupGuideSectionSchema.safeParse({ ...slackSection, evidence: ["a", "b", "c", "d", "e", "f"] }).success).toBe(false);
    const link = { label: "Docs", url: "https://docs.n8n.io/" };
    expect(setupGuideSectionSchema.safeParse({ ...slackSection, links: [link, link, link, link, link] }).success).toBe(false);
    expect(
      setupGuideSectionSchema.safeParse({ ...slackSection, links: [{ label: "Docs", url: "https://evil.test/" }] }).success,
    ).toBe(false);
  });
});

const importSection: SetupGuideSection = {
  id: "import",
  kind: "import",
  title: "Import the workflow",
  service: null,
  n8nCredentialType: null,
  status: null,
  provider: null,
  intro: "Bring the exported file into your n8n.",
  usedBy: [],
  evidence: [],
  steps: [
    { id: "import:1", text: "Open your n8n and create a new workflow.", copy: null },
    { id: "import:2", text: "Choose Import from File and pick the downloaded JSON.", copy: null },
  ],
  links: [{ label: "Importing workflows", url: "https://docs.n8n.io/workflows/export-import/" }],
};

const slackSection: SetupGuideSection = {
  id: "credential:slackApi",
  kind: "credential",
  title: "Connect Slack",
  service: "Slack",
  n8nCredentialType: "slackApi",
  status: "extra_setup",
  provider: null,
  intro: "Your app posts to Slack with an incoming webhook; n8n needs a bot token.",
  usedBy: ["Notify team"],
  evidence: ["SLACK_WEBHOOK_URL"],
  steps: [{ id: "credential:slackApi:1", text: "Create a Slack app with the chat:write scope.", copy: null }],
  links: [{ label: "Slack apps", url: "https://api.slack.com/apps" }],
};

describe("SetupGuide refine", () => {
  const guide: SetupGuide = { version: "1", stepCount: 3, sections: [importSection, slackSection] };

  it("accepts a consistent guide", () => {
    expect(setupGuideSchema.safeParse(guide).success).toBe(true);
  });

  it("rejects a wrong stepCount", () => {
    expect(setupGuideSchema.safeParse({ ...guide, stepCount: 2 }).success).toBe(false);
  });

  it("rejects duplicate step ids across sections", () => {
    const dup = { ...slackSection, steps: [{ id: "import:1", text: "Again.", copy: null }] };
    expect(setupGuideSchema.safeParse({ ...guide, sections: [importSection, dup] }).success).toBe(false);
  });

  it("section count bounds", () => {
    expect(setupGuideSchema.safeParse({ ...guide, stepCount: 2, sections: [importSection] }).success).toBe(false);
  });
});

describe("DTO additions", () => {
  it("Analysis requires detectedServices", () => {
    const base = {
      id: "00000000-0000-4000-8000-000000000001",
      projectId: "00000000-0000-4000-8000-000000000002",
      status: "done",
      progress: 100,
      branch: "main",
      commitSha: null,
      validation: null,
      counts: {
        filesConsidered: 0,
        filesRead: 0,
        filesBlocked: 0,
        filesBlockedByReason: { denied: 0, extension: 0, size: 0, cap: 0 },
        filesSkippedBudget: 0,
      },
      signals: [{ kind: "dependency", filePath: "package.json", line: null, label: "@supabase/supabase-js" }],
      errorCode: null,
      startedAt: null,
      finishedAt: null,
      platform: "n8n",
    };
    expect(analysisSchema.safeParse(base).success).toBe(false);
    expect(
      analysisSchema.safeParse({
        ...base,
        detectedServices: [{ credential: "Supabase", provider: null, pasteReady: true, evidence: ["@supabase/supabase-js"] }],
      }).success,
    ).toBe(true);
  });
});
