import { readFileSync } from "node:fs";
import { join } from "node:path";

import { siAirtable, siDiscord, siGithub, siGmail, siGooglesheets, siNotion, siPostgresql, siSupabase, siTelegram } from "simple-icons";
import { describe, expect, it } from "vitest";

import { SERVICE_LOGO, serviceLogo } from "@/features/flows/service-logo";
import { TIER1_NODE_NAMES, TIER2_NODE_NAMES } from "@/lib/n8n-catalog/allowlist";

const WITH_LOGO = {
  gmail: siGmail,
  googleSheets: siGooglesheets,
  notion: siNotion,
  airtable: siAirtable,
  github: siGithub,
  postgres: siPostgresql,
  supabase: siSupabase,
  discord: siDiscord,
  telegram: siTelegram,
} as const;

describe("service logo map (R2)", () => {
  it("has exactly the 32 allowed short node names as keys", () => {
    const allowed = [...TIER1_NODE_NAMES, ...TIER2_NODE_NAMES];
    expect(allowed).toHaveLength(32);
    expect(Object.keys(SERVICE_LOGO).sort()).toEqual([...allowed].sort());
  });

  it("has a logo for exactly the nine services and null for every other node", () => {
    for (const [name, icon] of Object.entries(SERVICE_LOGO)) {
      if (Object.hasOwn(WITH_LOGO, name)) {
        expect(icon, name).toBe(WITH_LOGO[name as keyof typeof WITH_LOGO]);
        expect(icon?.path.length, name).toBeGreaterThan(0);
      } else {
        expect(icon, name).toBeNull();
      }
    }
    expect(Object.values(SERVICE_LOGO).filter((icon) => icon !== null)).toHaveLength(9);
    for (const name of ["slack", "emailSend", "httpRequest", "if", "webhook"] as const) {
      expect(SERVICE_LOGO[name]).toBeNull();
    }
  });

  it("looks up full and short types; unknown types and prototype keys fall back", () => {
    expect(serviceLogo("n8n-nodes-base.gmail")).toBe(siGmail);
    expect(serviceLogo("postgres")).toBe(siPostgresql);
    expect(serviceLogo("n8n-nodes-base.slack")).toBeNull();
    expect(serviceLogo("n8n-nodes-base.unknownThing")).toBeNull();
    expect(serviceLogo("constructor")).toBeNull();
    expect(serviceLogo("__proto__")).toBeNull();
  });
});

describe("OC-21 source rules", () => {
  const ROOT = join(__dirname, "..", "..", "..");
  const TASK_FILES = [
    "src/features/flows/canvas-style.ts",
    "src/features/flows/service-logo.ts",
    "src/features/flows/components/service-logo.tsx",
    "src/features/flows/components/n8n-node.tsx",
    "src/features/flows/graph.ts",
    "src/features/flows/components/flow-canvas.tsx",
    "src/features/flows/copy.ts",
  ];
  const DANGEROUS = ["dangerously", "SetInnerHTML"].join("");

  it.each(TASK_FILES)("%s never sets inner HTML", (file) => {
    expect(readFileSync(join(ROOT, file), "utf8")).not.toContain(DANGEROUS);
  });

  it("imports simple-icons by name only and never uses an icon's svg string", () => {
    const sources = ["src/features/flows/service-logo.ts", "src/features/flows/components/service-logo.tsx"].map((file) =>
      readFileSync(join(ROOT, file), "utf8"),
    );
    for (const source of sources) {
      expect(source).not.toMatch(/import\s+\*\s+as\s+\w+\s+from\s+["']simple-icons["']/);
      expect(source).not.toMatch(/import\s+\w+\s+from\s+["']simple-icons["']/);
      expect(source).not.toMatch(/\.svg\b/);
    }
  });
});
