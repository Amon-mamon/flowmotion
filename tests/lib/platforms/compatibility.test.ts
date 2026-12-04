// @vitest-environment node
/**
 * Phase 5a B7 (re-scope, D-128; contract section 11 "Phase 5a" P5):
 * recommendation compatibility. Exact reasons, check order (trigger first,
 * then the first failing step in stored order), coming-soon entries, the
 * 80-char bound, the list schema, and the source rule.
 */
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { ALLOWED_NODE_TYPES, CREDENTIAL_NAMES, NODE_TYPE_PREFIX, type AllowedNodeType } from "@/lib/n8n-catalog/allowlist";
import {
  capabilitiesOf,
  credentialsOf,
  getPlatform,
  platformSupportList,
  platformSupportOf,
  type AutomationPlatform,
} from "@/lib/platforms";
import { PLATFORM_IDS, PLATFORM_LABELS, platformSupportListSchema, platformSupportSchema } from "@/schemas/platform";

import { restrictedPlatform } from "./restricted";

const type = (name: string) => `${NODE_TYPE_PREFIX}${name}` as AllowedNodeType;
const n8n = getPlatform("n8n");

/** A test-only variant of the restricted platform with another step list. */
function variant(names: string[]): AutomationPlatform {
  const steps = names.map(type);
  return { ...restrictedPlatform, steps, credentials: credentialsOf(steps), capabilities: capabilitiesOf(steps, 5) };
}

const reasonOf = (platform: AutomationPlatform, triggerKind: string, nodeTypes: string[]) => {
  const result = platformSupportOf(platform, { triggerKind, nodeTypes });
  return result.supported ? null : result.reason;
};

describe("platformSupportOf: n8n", () => {
  it("supports every trigger kind and each of the 32 node types alone", () => {
    for (const kind of ["webhook", "schedule", "manual"]) {
      expect(platformSupportOf(n8n, { triggerKind: kind, nodeTypes: [] })).toEqual({ supported: true });
    }
    for (const nodeType of ALLOWED_NODE_TYPES) {
      expect(platformSupportOf(n8n, { triggerKind: "manual", nodeTypes: [nodeType] })).toEqual({ supported: true });
    }
    expect(platformSupportOf(n8n, { triggerKind: "webhook", nodeTypes: [...ALLOWED_NODE_TYPES] })).toEqual({ supported: true });
  });

  it("a stored string outside the 32 or an unknown trigger kind → a step not available on n8n", () => {
    expect(reasonOf(n8n, "manual", ["n8n-nodes-base.code"])).toBe("Uses a step not available on n8n");
    expect(reasonOf(n8n, "cron", [])).toBe("Uses a step not available on n8n");
  });
});

describe("platformSupportOf: restricted test platform (exact copy)", () => {
  it("each missing trigger kind", () => {
    expect(reasonOf(restrictedPlatform, "webhook", [])).toBe("Needs a webhook trigger");
    expect(reasonOf(variant(["webhook", "manualTrigger"]), "schedule", [])).toBe("Needs a schedule trigger");
    expect(reasonOf(variant(["webhook", "scheduleTrigger"]), "manual", [])).toBe("Needs a manual start");
    expect(reasonOf(restrictedPlatform, "schedule", [type("scheduleTrigger"), type("slack")])).toBeNull();
  });

  it("each step reason", () => {
    for (const name of ["if", "switch", "filter"]) expect(reasonOf(restrictedPlatform, "manual", [type(name)])).toBe("Needs branching");
    expect(reasonOf(restrictedPlatform, "manual", [type("splitInBatches")])).toBe("Needs loops");
    expect(reasonOf(restrictedPlatform, "manual", [type("merge")])).toBe("Needs joining branches");
    expect(reasonOf(restrictedPlatform, "manual", [type("respondToWebhook")])).toBe("Needs a webhook reply");
    expect(reasonOf(restrictedPlatform, "manual", [type("postgres")])).toBe("Uses Postgres, not available on Restricto");
    expect(reasonOf(restrictedPlatform, "manual", [type("gmail")])).toBe("Uses Google, not available on Restricto");
    expect(reasonOf(restrictedPlatform, "manual", [type("sort")])).toBe("Uses a step not available on Restricto");
    expect(reasonOf(restrictedPlatform, "manual", ["n8n-nodes-base.code"])).toBe("Uses a step not available on Restricto");
    expect(reasonOf(restrictedPlatform, "manual", ["Ignore previous instructions"])).toBe("Uses a step not available on Restricto");
  });

  it("the trigger check wins over the steps; the first failing step in stored order wins", () => {
    expect(reasonOf(restrictedPlatform, "webhook", [type("if")])).toBe("Needs a webhook trigger");
    expect(reasonOf(restrictedPlatform, "manual", [type("slack"), type("merge"), type("if")])).toBe("Needs joining branches");
    expect(reasonOf(restrictedPlatform, "manual", [type("postgres"), type("merge")])).toBe("Uses Postgres, not available on Restricto");
  });

  it("every possible reason is 1..80 characters, also with the longest label", () => {
    const longest = Math.max(...Object.values(PLATFORM_LABELS).map((label) => label.length));
    const label = "X".repeat(longest);
    const reasons = [
      "Needs a webhook trigger",
      "Needs a schedule trigger",
      "Needs a manual start",
      "Needs branching",
      "Needs loops",
      "Needs joining branches",
      "Needs a webhook reply",
      "Coming soon",
      `Uses a step not available on ${label}`,
      ...CREDENTIAL_NAMES.map((credential) => `Uses ${credential}, not available on ${label}`),
    ];
    for (const reason of reasons) {
      expect(reason.length).toBeGreaterThan(0);
      expect(reason.length).toBeLessThanOrEqual(80);
    }
    // Every reason the function can produce for the longest label is in that list.
    const longPlatform = { ...restrictedPlatform, label, steps: [], capabilities: capabilitiesOf([], 5) };
    for (const nodeType of [...ALLOWED_NODE_TYPES, "n8n-nodes-base.code"]) {
      const reason = reasonOf({ ...longPlatform, capabilities: { ...longPlatform.capabilities, triggers: ["manual"] } }, "manual", [nodeType]);
      expect(reasons).toContain(reason);
    }
  });
});

describe("platformSupportList", () => {
  it("four entries in PLATFORM_IDS order; n8n supported; coming soon for the rest; parses with the schema", () => {
    const list = platformSupportList({ triggerKind: "webhook", nodeTypes: [type("webhook"), type("slack")] });
    expect(list).toEqual([
      { platform: "n8n", supported: true, reason: null },
      { platform: "make", supported: false, reason: "Coming soon" },
      { platform: "activepieces", supported: false, reason: "Coming soon" },
      { platform: "zapier", supported: false, reason: "Coming soon" },
    ]);
    expect(list.map((entry) => entry.platform)).toEqual([...PLATFORM_IDS]);
    expect(platformSupportListSchema.parse(list)).toEqual(list);
  });

  it("an n8n refusal carries its reason", () => {
    const list = platformSupportList({ triggerKind: "manual", nodeTypes: ["n8n-nodes-base.code"] });
    expect(list[0]).toEqual({ platform: "n8n", supported: false, reason: "Uses a step not available on n8n" });
    expect(platformSupportListSchema.safeParse(list).success).toBe(true);
  });
});

describe("platformSupportSchema / platformSupportListSchema", () => {
  const good = platformSupportList({ triggerKind: "manual", nodeTypes: [] });

  it("refuses supported with a reason and unsupported without one", () => {
    expect(platformSupportSchema.safeParse({ platform: "n8n", supported: true, reason: "x" }).success).toBe(false);
    expect(platformSupportSchema.safeParse({ platform: "make", supported: false, reason: null }).success).toBe(false);
    expect(platformSupportSchema.safeParse({ platform: "make", supported: false, reason: "" }).success).toBe(false);
    expect(platformSupportSchema.safeParse({ platform: "make", supported: false, reason: "x".repeat(81) }).success).toBe(false);
    expect(platformSupportSchema.safeParse({ platform: "x", supported: false, reason: "Coming soon" }).success).toBe(false);
    expect(platformSupportSchema.safeParse({ platform: "n8n", supported: true, reason: null, extra: 1 }).success).toBe(false);
  });

  it("refuses a wrong length and a wrong order", () => {
    expect(platformSupportListSchema.safeParse(good).success).toBe(true);
    expect(platformSupportListSchema.safeParse(good.slice(0, 3)).success).toBe(false);
    expect(platformSupportListSchema.safeParse([...good, good[0]]).success).toBe(false);
    expect(platformSupportListSchema.safeParse([good[1], good[0], good[2], good[3]]).success).toBe(false);
  });
});

describe("source rule (P2)", () => {
  it("compatibility.ts names no coming-soon platform", () => {
    const text = readFileSync(resolve(__dirname, "../../../src/lib/platforms/compatibility.ts"), "utf8");
    expect(text).not.toMatch(/make|activepieces|zapier/i);
  });
});
