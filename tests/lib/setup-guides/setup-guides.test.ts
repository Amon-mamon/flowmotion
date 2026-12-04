// @vitest-environment node
import { describe, expect, it } from "vitest";

import { scanModelText } from "@/lib/analysis/model-text";
import { compileFlow } from "@/lib/compiler";
import { WARNING_MESSAGES, WARNING_WRITES } from "@/lib/compiler/checklist";
import { describeCron } from "@/lib/explain/cron";
import { explainFlow } from "@/lib/explain/flow";
import { checkFlowSpec } from "@/lib/flowspec";
import { catalogNode } from "@/lib/n8n-catalog/catalog";
import { NODE_PROFILES } from "@/lib/n8n-catalog/profiles";
import { computeReadiness } from "@/lib/services/readiness";
import { buildSetupGuide, WARNING_MESSAGES_TEXT, WARNING_WRITES_TEXT } from "@/lib/setup-guides/build";
import {
  ACTIVATE_SECTION,
  CREDENTIAL_GUIDES,
  IMPORT_SECTION,
  NODE_CREDENTIAL_TYPE,
  OWN_API_SECTION,
  PLACEHOLDERS_SECTION,
  SCHEDULE_SECTION,
  TEMPLATE_PUBLISH,
  WEBHOOK_SECTION,
  type StepDef,
} from "@/lib/setup-guides/content";
import { FALLBACK_ROLE, PLACEHOLDER_HINTS, placeholderHint } from "@/lib/setup-guides/hints";
import { SETUP_GUIDES_VERSION } from "@/lib/setup-guides/version";
import type { FlowSpec } from "@/schemas/flowspec";
import { setupGuideLinkSchema, setupGuideSchema, type DetectedService, type SetupGuide } from "@/schemas/services";

import { clone, loadDraft, loadSpec, SPEC_NAMES } from "../flow/helpers";

const FLOW_ID = "f1000000-0000-4000-8000-000000000001";

function guideFor(spec: FlowSpec, detected: readonly DetectedService[] = []): SetupGuide {
  const { checklist } = compileFlow(spec);
  return buildSetupGuide({ flowId: FLOW_ID, spec, checklist, explanation: explainFlow(spec, checklist), detected });
}

const svc = (credential: DetectedService["credential"], extra: Partial<DetectedService> = {}): DetectedService => ({
  credential,
  provider: null,
  pasteReady: true,
  evidence: ["NAME"],
  ...extra,
});

const EXPECTED_VARIANTS: Record<string, string[]> = {
  smtp: ["new", "existing", "resend", "sendgrid", "postmark"],
  gmailOAuth2: ["new"],
  googleSheetsOAuth2Api: ["new"],
  slackApi: ["new", "extra", "existing"],
  discordWebhookApi: ["new", "existing"],
  telegramApi: ["new", "existing"],
  notionApi: ["new", "existing"],
  airtableTokenApi: ["new", "existing"],
  githubApi: ["new", "existing"],
  postgres: ["new", "existing", "supabase"],
  supabaseApi: ["new", "existing"],
};

function allStrings(): string[] {
  const out: string[] = [];
  const stepText = (step: StepDef) => (typeof step === "string" ? [] : [step.text, ...(step.copy === undefined ? [] : [step.copy])]);
  for (const guide of Object.values(CREDENTIAL_GUIDES)) {
    out.push(guide.title, guide.n8nName, ...guide.links.map((l) => l.label));
    for (const steps of Object.values(guide.variants)) for (const step of steps ?? []) out.push(...stepText(step));
  }
  out.push(IMPORT_SECTION.title, IMPORT_SECTION.intro, ...IMPORT_SECTION.steps, OWN_API_SECTION.title, OWN_API_SECTION.intro, OWN_API_SECTION.auth);
  out.push(PLACEHOLDERS_SECTION.title, PLACEHOLDERS_SECTION.intro, WEBHOOK_SECTION.title, WEBHOOK_SECTION.intro, ...WEBHOOK_SECTION.steps("Hook"));
  out.push(SCHEDULE_SECTION.title, SCHEDULE_SECTION.intro, ACTIVATE_SECTION.manual, ACTIVATE_SECTION.webhook, ACTIVATE_SECTION.schedule, TEMPLATE_PUBLISH);
  out.push(...Object.values(PLACEHOLDER_HINTS));
  return out;
}

describe("setup guide content (D-96, node-catalog.md 'Setup guides')", () => {
  it("covers exactly the 11 types with every named variant", () => {
    expect(Object.keys(CREDENTIAL_GUIDES).sort()).toEqual([...new Set(Object.values(NODE_CREDENTIAL_TYPE))].sort());
    expect(Object.keys(CREDENTIAL_GUIDES)).toHaveLength(11);
    for (const [type, variants] of Object.entries(EXPECTED_VARIANTS)) {
      expect(Object.keys(CREDENTIAL_GUIDES[type as keyof typeof CREDENTIAL_GUIDES].variants).sort()).toEqual([...variants].sort());
    }
  });

  it("every credentialed node maps to a type in its catalog credentials, and to its profile's credential", () => {
    const credentialed = Object.values(NODE_PROFILES).filter((p) => p.credential !== null).map((p) => p.type);
    expect(Object.keys(NODE_CREDENTIAL_TYPE).sort()).toEqual([...credentialed].sort());
    for (const [nodeType, credentialType] of Object.entries(NODE_CREDENTIAL_TYPE)) {
      expect(catalogNode(nodeType)?.credentials).toContain(credentialType);
      expect(CREDENTIAL_GUIDES[credentialType].credential).toBe(NODE_PROFILES[nodeType as keyof typeof NODE_PROFILES].credential);
    }
  });

  it("every link parses (https, allowed host)", () => {
    const links = [
      ...IMPORT_SECTION.links,
      ...Object.values(CREDENTIAL_GUIDES).flatMap((g) => [...g.links, ...Object.values(g.providerLinks ?? {}).flat()]),
    ];
    expect(links.length).toBeGreaterThan(20);
    for (const link of links) expect(setupGuideLinkSchema.safeParse(link).success).toBe(true);
  });

  it.each([
    "http://docs.n8n.io/",
    "https://example.com/",
    "https://docs.n8n.io.evil.test/",
    "https://user@docs.n8n.io/",
    "https://docs.n8n.io:8443/",
  ])("the link schema rejects %s", (url) => {
    expect(setupGuideLinkSchema.safeParse({ label: "x", url }).success).toBe(false);
  });

  it("no step text, intro, or title contains ://, and the secret scanner finds nothing", () => {
    const strings = allStrings();
    expect(strings.length).toBeGreaterThan(100);
    for (const s of strings) {
      expect(s).not.toContain("://");
      expect(scanModelText(s)).toBe(false);
    }
  });

  it("every placeholder role used by a profile has a hint; unknown roles use the fallback", () => {
    const roles = [
      "The base address of your API",
      "The sender email address",
      "The recipient email address",
      "The Slack channel to post in",
      "The Telegram chat id",
      "The id of your Google spreadsheet",
      "The sheet (tab) name",
      "The id of your Notion database",
      "The id of your Airtable base",
      "The Airtable table name",
      "The GitHub account or organization",
      "The GitHub repository name",
      "A value used in the text of this step",
      FALLBACK_ROLE,
    ];
    expect(Object.keys(PLACEHOLDER_HINTS).sort()).toEqual([...roles].sort());
    expect(placeholderHint("Something else")).toBe(PLACEHOLDER_HINTS[FALLBACK_ROLE]);
    expect(placeholderHint("constructor")).toBe(PLACEHOLDER_HINTS[FALLBACK_ROLE]);
  });

  it("the activate condition uses the compiler's exact warning sentences", () => {
    expect(WARNING_WRITES_TEXT).toBe(WARNING_WRITES);
    expect(WARNING_MESSAGES_TEXT).toBe(WARNING_MESSAGES);
    expect(SETUP_GUIDES_VERSION).toBe("1");
  });
});

const ORDER = ["import", "credential", "own_api", "placeholders", "webhook", "schedule", "activate"];

describe.each(SPEC_NAMES)("buildSetupGuide on conformance spec %s", (name) => {
  const spec = loadSpec(name);
  const { checklist } = compileFlow(spec);
  const guide = guideFor(spec);

  it("parses, unique ids, stepCount = sum, sections in G5 order, deterministic", () => {
    expect(setupGuideSchema.safeParse(guide).success).toBe(true);
    const ids = guide.sections.flatMap((s) => s.steps.map((step) => step.id));
    expect(new Set(ids).size).toBe(ids.length);
    expect(guide.stepCount).toBe(ids.length);
    const kinds = guide.sections.map((s) => s.kind);
    expect([...kinds].sort((a, b) => ORDER.indexOf(a) - ORDER.indexOf(b))).toEqual(kinds);
    expect(kinds[0]).toBe("import");
    expect(kinds[kinds.length - 1]).toBe("activate");
    expect(guideFor(spec)).toEqual(guide);
  });

  it("one step per checklist placeholder with copy = token and a hint", () => {
    const section = guide.sections.find((s) => s.kind === "placeholders");
    if (checklist.placeholders.length === 0) {
      expect(section).toBeUndefined();
      return;
    }
    expect(section?.steps.map((s) => s.copy)).toEqual(checklist.placeholders.map((p) => p.name));
    for (const [i, step] of (section?.steps ?? []).entries()) {
      const entry = checklist.placeholders[i];
      expect(step.id).toBe(`placeholder:${entry?.name ?? ""}`);
      expect(Object.values(PLACEHOLDER_HINTS).some((hint) => step.text.includes(hint))).toBe(true);
      if ((entry?.usedBy.length ?? 0) > 0) expect(step.text.endsWith(` Used by ${entry?.usedBy.join(", ") ?? ""}.`)).toBe(true);
    }
  });

  it("webhook / schedule section only for that trigger; schedule text uses describeCron", () => {
    const trigger = spec.nodes.find((n) => n.nodeType.endsWith(".webhook") || n.nodeType.endsWith(".scheduleTrigger") || n.nodeType.endsWith(".manualTrigger"));
    const has = (kind: string) => guide.sections.some((s) => s.kind === kind);
    expect(has("webhook")).toBe(trigger?.nodeType === "n8n-nodes-base.webhook");
    expect(has("schedule")).toBe(trigger?.nodeType === "n8n-nodes-base.scheduleTrigger");
    expect(has("own_api")).toBe(spec.nodes.some((n) => n.nodeType === "n8n-nodes-base.httpRequest"));
    if (trigger?.nodeType === "n8n-nodes-base.scheduleTrigger") {
      const text = guide.sections.find((s) => s.kind === "schedule")?.steps[0]?.text ?? "";
      expect(text).toContain(`It runs ${describeCron(String(trigger.params.cron))}.`);
    }
    const activate = guide.sections.find((s) => s.kind === "activate");
    const publishes = trigger?.nodeType !== "n8n-nodes-base.manualTrigger";
    expect(activate?.steps.map((s) => s.text).includes(TEMPLATE_PUBLISH)).toBe(publishes);
  });

  it("credential status matches computeReadiness for the same inputs (none detected and all detected)", () => {
    const required = spec.requiredCredentials.map((c) => c.type);
    const everything = required.map((credential) => svc(credential));
    for (const detected of [[], everything]) {
      const readiness = computeReadiness(required, detected);
      for (const section of guideFor(spec, detected).sections.filter((s) => s.kind === "credential")) {
        const service = section.service;
        if (service === null) throw new Error("credential section without service");
        const cls = readiness.usesExisting.includes(service)
          ? "existing"
          : readiness.extraSetup.includes(service)
            ? "extra_setup"
            : "new_service";
        expect(section.status).toBe(cls);
      }
    }
  });

  it("{reuse} never appears for a type used by one node", () => {
    for (const section of guide.sections.filter((s) => s.kind === "credential")) {
      if (section.usedBy.length < 2) expect(section.steps.some((s) => s.text.startsWith("Pick the same credential"))).toBe(false);
    }
  });
});

describe("buildSetupGuide specifics", () => {
  it("{reuse} lists the other labels when a type has two nodes", () => {
    const draft = clone(loadDraft("order-webhook"));
    const sales = draft.nodes.find((n) => n.nodeType === "n8n-nodes-base.slack");
    const index = draft.nodes.findIndex((n) => n.nodeType === "n8n-nodes-base.emailSend");
    if (sales === undefined || index < 0) throw new Error("fixture changed");
    draft.nodes[index] = { ...clone(sales), key: draft.nodes[index]?.key ?? "x", label: "Notify Ops" };
    const result = checkFlowSpec(draft, null);
    if (!result.ok) throw new Error(JSON.stringify(result.errors));
    const slack = guideFor(result.spec).sections.find((s) => s.id === "credential:slackApi");
    expect(slack?.usedBy).toHaveLength(2);
    const other = slack?.usedBy.find((label) => label !== slack.usedBy[0]) ?? "";
    expect(slack?.steps.some((s) => s.text === `Pick the same credential on the other nodes that use it: ${other}.`)).toBe(true);
  });

  it("a Resend-detected SMTP flow gets the Resend variant with copy smtp.resend.com and the Resend link", () => {
    const spec = loadSpec("order-webhook");
    const smtp = guideFor(spec, [svc("SMTP", { provider: "resend", evidence: ["resend"] })]).sections.find((s) => s.id === "credential:smtp");
    expect(smtp).toMatchObject({ status: "existing", provider: "resend", evidence: ["resend"] });
    expect(smtp?.intro).toBe("Your app already uses Email (SMTP) via Resend. Reuse its existing settings; no new account needed.");
    expect(smtp?.steps.map((s) => s.copy)).toContain("smtp.resend.com");
    expect(smtp?.links.map((l) => l.url)).toContain("https://resend.com/docs/send-with-smtp");
  });

  it("intros: new, Slack webhook only, Discord bot only, Google, GitHub not detected", () => {
    const order = loadSpec("order-webhook");
    const slackNew = guideFor(order).sections.find((s) => s.id === "credential:slackApi");
    expect(slackNew?.intro).toBe(
      "This flow needs Slack, which Flow Motion did not find in your app. Set it up once; n8n then uses it every time the flow runs.",
    );
    const slackExtra = guideFor(order, [svc("Slack", { pasteReady: false })]).sections.find((s) => s.id === "credential:slackApi");
    expect(slackExtra?.status).toBe("extra_setup");
    expect(slackExtra?.intro).toContain("incoming webhook");
    expect(slackExtra?.steps[0]?.text).toContain("pick the app your workspace already uses");

    const triage = loadSpec("support-triage");
    const sections = guideFor(triage, [svc("Discord", { pasteReady: false })]).sections;
    expect(sections.find((s) => s.id === "credential:discordWebhookApi")?.intro).toContain("Discord bot");
    expect(sections.find((s) => s.id === "credential:githubApi")).toMatchObject({
      status: "extra_setup",
      intro: "Your code is on GitHub, so you already have an account. n8n needs its own access token, which takes a few extra steps.",
    });

    const nightly = loadSpec("nightly-report");
    const gmail = guideFor(nightly, [svc("Google", { pasteReady: false })]).sections.find((s) => s.id === "credential:gmailOAuth2");
    expect(gmail?.status).toBe("extra_setup");
    expect(gmail?.intro).toContain("n8n still needs its own Google sign-in");
    expect(gmail?.steps.map((s) => s.copy)).toContain("Gmail API");
  });

  it("Supabase-hosted Postgres gets the Supabase variant and dashboard link", () => {
    const pg = guideFor(loadSpec("lead-import"), [svc("Postgres", { provider: "supabase" }), svc("Supabase")]).sections.find(
      (s) => s.id === "credential:postgres",
    );
    expect(pg?.steps[0]?.text).toContain("Session pooler");
    expect(pg?.links.map((l) => l.url)).toContain("https://supabase.com/dashboard");
  });

  it("activate step 1 gets the test-target sentence when the flow sends or writes", () => {
    const guide = guideFor(loadSpec("order-webhook"));
    expect(guide.sections.find((s) => s.kind === "activate")?.steps[0]?.text).toBe(
      `${ACTIVATE_SECTION.webhook}${ACTIVATE_SECTION.testTarget}`,
    );
  });

  it("throws on a node without a profile (the view logs and returns null)", () => {
    const spec = loadSpec("order-webhook");
    const { checklist } = compileFlow(spec);
    const explanation = explainFlow(spec, checklist);
    const bad = clone(spec);
    const slack = bad.nodes.find((n) => n.nodeType === "n8n-nodes-base.slack");
    if (slack !== undefined) slack.params = { channel: "#general" };
    expect(() => buildSetupGuide({ flowId: FLOW_ID, spec: bad, checklist, explanation, detected: [] })).toThrow();
  });
});
