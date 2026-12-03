// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  classifyCredential,
  computeReadiness,
  credentialsForNodeTypes,
  recommendationCredentials,
  recommendationReadiness,
} from "@/lib/services/readiness";
import { serviceReadinessSchema, type DetectedService } from "@/schemas/services";

const svc = (credential: DetectedService["credential"], pasteReady = true): DetectedService => ({
  credential,
  provider: null,
  pasteReady,
  evidence: ["X"],
});

describe("classifyCredential (G3, D-94)", () => {
  it("each class", () => {
    expect(classifyCredential("SMTP", [svc("SMTP")])).toBe("usesExisting");
    expect(classifyCredential("Slack", [svc("Slack", false)])).toBe("extraSetup");
    expect(classifyCredential("Slack", [])).toBe("newServices");
  });

  it("Google detected → extraSetup even when pasteReady; undetected → newServices", () => {
    expect(classifyCredential("Google", [svc("Google", false)])).toBe("extraSetup");
    expect(classifyCredential("Google", [svc("Google", true)])).toBe("extraSetup");
    expect(classifyCredential("Google", [])).toBe("newServices");
  });

  it("GitHub undetected → extraSetup; with a token → usesExisting", () => {
    expect(classifyCredential("GitHub", [])).toBe("extraSetup");
    expect(classifyCredential("GitHub", [svc("GitHub")])).toBe("usesExisting");
  });
});

describe("computeReadiness", () => {
  it("no credential → ready with three empty lists", () => {
    expect(computeReadiness([], [])).toEqual({ level: "ready", usesExisting: [], extraSetup: [], newServices: [] });
  });

  it("dedupes, orders by CREDENTIAL_NAMES, level rule, always parses", () => {
    const r = computeReadiness(["Supabase", "Slack", "SMTP", "Slack", "Google", "GitHub"], [svc("SMTP"), svc("Supabase"), svc("Google")]);
    expect(r).toEqual({
      level: "needs_setup",
      usesExisting: ["SMTP", "Supabase"],
      extraSetup: ["Google", "GitHub"],
      newServices: ["Slack"],
    });
    expect(serviceReadinessSchema.safeParse(r).success).toBe(true);
    expect(computeReadiness(["SMTP", "Postgres"], [svc("SMTP"), svc("Postgres")]).level).toBe("ready");
  });
});

describe("recommendation credentials (node_types ∪ valid required_credentials)", () => {
  it("credentialsForNodeTypes: profiles only; httpRequest and core nodes add nothing; unknown types skipped", () => {
    expect(
      credentialsForNodeTypes([
        "n8n-nodes-base.webhook",
        "n8n-nodes-base.httpRequest",
        "n8n-nodes-base.slack",
        "n8n-nodes-base.gmail",
        "n8n-nodes-base.googleSheets",
        "n8n-nodes-base.code",
      ]),
    ).toEqual(["Slack", "Google"]);
  });

  it("a model that lists no credential for a slack node still gets Slack", () => {
    const r = recommendationReadiness(["n8n-nodes-base.webhook", "n8n-nodes-base.slack"], [], []);
    expect(r).toEqual({ level: "needs_setup", usesExisting: [], extraSetup: [], newServices: ["Slack"] });
  });

  it("invalid names dropped; valid extra names added", () => {
    expect(recommendationCredentials(["n8n-nodes-base.emailSend"], ["Stripe", "slack", "Notion", "SMTP"])).toEqual(["SMTP", "Notion"]);
    const r = recommendationReadiness(["n8n-nodes-base.emailSend"], ["Twilio"], [svc("SMTP")]);
    expect(r.level).toBe("ready");
  });
});

describe("serviceReadinessSchema refine (B8)", () => {
  it("rejects overlapping lists and a wrong level", () => {
    expect(
      serviceReadinessSchema.safeParse({ level: "needs_setup", usesExisting: ["SMTP"], extraSetup: ["SMTP"], newServices: [] }).success,
    ).toBe(false);
    expect(serviceReadinessSchema.safeParse({ level: "ready", usesExisting: [], extraSetup: [], newServices: ["Slack"] }).success).toBe(false);
  });
});
