import { describe, expect, it } from "vitest";

import {
  PROVIDER_LABEL,
  READINESS_LABEL,
  SERVICE_ICON,
  SERVICE_LABEL,
  joinNames,
  readinessLine,
  serviceName,
} from "@/features/automation/services";
import { CREDENTIAL_NAMES } from "@/lib/n8n-catalog/allowlist";
import { SERVICE_PROVIDERS, type ServiceReadiness } from "@/schemas/services";

describe("service names (design.md, Phase 3d, exact)", () => {
  it("has a label and a lucide icon for every credential, in catalog order", () => {
    expect(Object.keys(SERVICE_LABEL)).toEqual([...CREDENTIAL_NAMES]);
    expect(Object.keys(SERVICE_ICON)).toEqual([...CREDENTIAL_NAMES]);
  });

  it.each([
    ["SMTP", "Email (SMTP)"],
    ["Slack", "Slack"],
    ["Discord", "Discord"],
    ["Telegram", "Telegram"],
    ["Google", "Google"],
    ["Notion", "Notion"],
    ["Airtable", "Airtable"],
    ["GitHub", "GitHub"],
    ["Postgres", "Postgres"],
    ["Supabase", "Supabase"],
  ] as const)("%s is %s", (credential, label) => {
    expect(SERVICE_LABEL[credential]).toBe(label);
  });

  it("has a label for every provider", () => {
    expect(Object.keys(PROVIDER_LABEL)).toEqual([...SERVICE_PROVIDERS]);
    expect(PROVIDER_LABEL).toEqual({
      resend: "Resend",
      sendgrid: "SendGrid",
      postmark: "Postmark",
      supabase: "Supabase",
    });
  });
});

describe("serviceName", () => {
  it("adds the provider as '<name> via <provider>'", () => {
    expect(serviceName("SMTP", "resend")).toBe("Email (SMTP) via Resend");
    expect(serviceName("Postgres", "supabase")).toBe("Postgres via Supabase");
    expect(serviceName("SMTP", "sendgrid")).toBe("Email (SMTP) via SendGrid");
  });

  it("uses the plain name when there is no provider", () => {
    expect(serviceName("Slack", null)).toBe("Slack");
  });
});

describe("joinNames", () => {
  it("joins with ', ' and ' and ' before the last", () => {
    expect(joinNames([])).toBe("");
    expect(joinNames(["A"])).toBe("A");
    expect(joinNames(["A", "B"])).toBe("A and B");
    expect(joinNames(["A", "B", "C"])).toBe("A, B and C");
    expect(joinNames(["A", "B", "C", "D"])).toBe("A, B, C and D");
  });
});

describe("readinessLine (design.md, Phase 3d, exact)", () => {
  const line = (overrides: Partial<ServiceReadiness> & Pick<ServiceReadiness, "level">) =>
    readinessLine({ usesExisting: [], extraSetup: [], newServices: [], ...overrides });

  it("ready with nothing used", () => {
    expect(line({ level: "ready" })).toBe("No new account needed.");
  });

  it("ready with one existing service", () => {
    expect(line({ level: "ready", usesExisting: ["Postgres"] })).toBe(
      "No new account needed. Uses Postgres from your app.",
    );
  });

  it("ready with two existing services uses 'A and B'", () => {
    expect(line({ level: "ready", usesExisting: ["SMTP", "Postgres"] })).toBe(
      "No new account needed. Uses Email (SMTP) and Postgres from your app.",
    );
  });

  it("ready with three existing services uses 'A, B and C'", () => {
    expect(line({ level: "ready", usesExisting: ["Slack", "Google", "Notion"] })).toBe(
      "No new account needed. Uses Slack, Google and Notion from your app.",
    );
  });

  it("needs setup with a new service", () => {
    expect(line({ level: "needs_setup", newServices: ["Slack"] })).toBe("New service: Slack");
  });

  it("needs setup with extra steps", () => {
    expect(line({ level: "needs_setup", extraSetup: ["Google"] })).toBe("Extra steps: Google");
  });

  it("needs setup with both parts joined by ' · '", () => {
    expect(line({ level: "needs_setup", newServices: ["Slack"], extraSetup: ["Google"] })).toBe(
      "New service: Slack · Extra steps: Google",
    );
  });

  it("labels every readiness level", () => {
    expect(READINESS_LABEL).toEqual({ ready: "Ready", needs_setup: "Needs setup" });
  });
});
