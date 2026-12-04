import { describe, expect, it } from "vitest";

import { DEFAULT_PLATFORM_STYLE } from "@/features/flows/canvas-style";
import {
  PLATFORM_CARDS,
  PLATFORM_COPY,
  buildsInPlatforms,
  canvasStyleFor,
  comingSoonNote,
  platformChoices,
  showGenerateButton,
} from "@/features/platforms/platforms";
import { PLATFORM_IDS, type PlatformId } from "@/schemas/platform";

type Support = { platform: PlatformId; supported: boolean; reason: string | null };
type Flow = { platform: PlatformId; status: "generating" | "ready" | "failed" };

const soon = (platform: PlatformId): Support => ({ platform, supported: false, reason: "Coming soon" });
const supportWith = (n8n: Support): Support[] => [n8n, soon("make"), soon("activepieces"), soon("zapier")];
const n8nOk = supportWith({ platform: "n8n", supported: true, reason: null });
const n8nNo = supportWith({ platform: "n8n", supported: false, reason: "Needs branching" });
const kinds = (support: Support[], flows: Flow[]) =>
  platformChoices(support, flows).map((choice) => [choice.card.id, choice.state]);

describe("PLATFORM_CARDS (Phase 5a)", () => {
  it("one card per PLATFORM_IDS id, in that order, with the exact copy", () => {
    expect(PLATFORM_CARDS.map((c) => c.id)).toEqual([...PLATFORM_IDS]);
    expect(PLATFORM_CARDS).toEqual([
      {
        id: "n8n",
        label: "n8n",
        description: "Open-source workflow automation. You download a JSON file and import it into n8n.",
        live: true,
      },
      {
        id: "make",
        label: "Make",
        description: "Visual automation scenarios. You will import a blueprint file into Make.",
        live: false,
      },
      {
        id: "activepieces",
        label: "Activepieces",
        description: "Open-source automation. You will import a JSON file into Activepieces.",
        live: false,
      },
      {
        id: "zapier",
        label: "Zapier",
        description: "Zaps you build step by step in Zapier with Flow Motion's guide. No file to import.",
        live: false,
      },
    ]);
  });
});

describe("PLATFORM_COPY (Phase 5a)", () => {
  it("n8n keeps today's exact strings", () => {
    expect(PLATFORM_COPY.n8n).toEqual({
      exportHeading: "Export to n8n",
      exportButton: "Download n8n JSON",
      importHelper: "In n8n, choose Import from File and select this file. Flow Motion does not run flows for you.",
      canvasStyle: "n8n",
      exportFile: { extension: ".n8n.json", fallback: "flow.n8n.json" },
    });
  });

  it("canvasStyleFor: a live platform uses its copy's style; others use the default (R5a-8)", () => {
    expect(canvasStyleFor("n8n")).toBe(PLATFORM_COPY.n8n.canvasStyle);
    expect(canvasStyleFor("make")).toBe(DEFAULT_PLATFORM_STYLE);
    expect(canvasStyleFor("zapier")).toBe(DEFAULT_PLATFORM_STYLE);
  });

  it("has an entry only for live platforms", () => {
    expect(Object.keys(PLATFORM_COPY)).toEqual(["n8n"]);
  });
});

describe("platformChoices (Phase 5a, D-133)", () => {
  it("n8n supported with no flow: available; the rest coming soon, in PLATFORM_IDS order", () => {
    expect(kinds(n8nOk, [])).toEqual([
      ["n8n", { kind: "available" }],
      ["make", { kind: "coming_soon" }],
      ["activepieces", { kind: "coming_soon" }],
      ["zapier", { kind: "coming_soon" }],
    ]);
  });

  it.each(["generating", "ready"] as const)("a %s entry makes the platform already_generated", (status) => {
    expect(kinds(n8nOk, [{ platform: "n8n", status }])[0]).toEqual(["n8n", { kind: "already_generated" }]);
  });

  it("only a failed entry keeps the platform available", () => {
    expect(kinds(n8nOk, [{ platform: "n8n", status: "failed" }])[0]).toEqual(["n8n", { kind: "available" }]);
  });

  it("unsupported carries the server reason", () => {
    expect(kinds(n8nNo, [])[0]).toEqual(["n8n", { kind: "unsupported", reason: "Needs branching" }]);
  });

  it("already_generated wins over unsupported", () => {
    expect(kinds(n8nNo, [{ platform: "n8n", status: "ready" }])[0]).toEqual(["n8n", { kind: "already_generated" }]);
  });

  it("coming soon wins for Make, Activepieces, and Zapier even with an entry or a supported flag", () => {
    const support: Support[] = [
      { platform: "n8n", supported: true, reason: null },
      { platform: "make", supported: true, reason: null },
      { platform: "activepieces", supported: true, reason: null },
      { platform: "zapier", supported: true, reason: null },
    ];
    const flows: Flow[] = [
      { platform: "make", status: "ready" },
      { platform: "activepieces", status: "generating" },
      { platform: "zapier", status: "failed" },
    ];
    expect(kinds(support, flows).slice(1)).toEqual([
      ["make", { kind: "coming_soon" }],
      ["activepieces", { kind: "coming_soon" }],
      ["zapier", { kind: "coming_soon" }],
    ]);
  });

  it("a live platform missing from the list is unsupported, never available", () => {
    expect(kinds([], [])[0]).toEqual(["n8n", { kind: "unsupported", reason: "Not available" }]);
  });
});

describe("showGenerateButton (design.md \"Card action area\", D-133)", () => {
  it("shown with no flow, supported or not", () => {
    expect(showGenerateButton(n8nOk, [])).toBe(true);
    expect(showGenerateButton(n8nNo, [])).toBe(true);
  });

  it("shown when the only flow failed", () => {
    expect(showGenerateButton(n8nOk, [{ platform: "n8n", status: "failed" }])).toBe(true);
  });

  it.each(["generating", "ready"] as const)("hidden when n8n (the only live platform) is %s", (status) => {
    expect(showGenerateButton(n8nOk, [{ platform: "n8n", status }])).toBe(false);
  });
});

describe("buildsInPlatforms", () => {
  it("lists supported live platforms in PLATFORM_IDS order", () => {
    expect(buildsInPlatforms(n8nOk)).toEqual(["n8n"]);
  });

  it("is empty when nothing is supported", () => {
    expect(buildsInPlatforms(n8nNo)).toEqual([]);
  });

  it("never lists a coming-soon platform", () => {
    expect(buildsInPlatforms([{ platform: "make", supported: true, reason: null }])).toEqual([]);
  });
});

describe("comingSoonNote (exact copy)", () => {
  it("names the coming-soon platforms", () => {
    expect(comingSoonNote()).toBe(
      "Each recommendation shows the platforms that can build it. You choose one when you generate. Make, Activepieces, and Zapier are coming soon.",
    );
  });
});
