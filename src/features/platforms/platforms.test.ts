import { describe, expect, it } from "vitest";

import { PLATFORM_CARDS, PLATFORM_COPY } from "@/features/platforms/platforms";
import { PLATFORM_IDS } from "@/schemas/platform";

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
    });
  });

  it("has an entry only for live platforms", () => {
    expect(Object.keys(PLATFORM_COPY)).toEqual(["n8n"]);
  });
});
