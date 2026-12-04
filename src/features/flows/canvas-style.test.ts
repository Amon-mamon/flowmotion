import { describe, expect, it } from "vitest";

import { DEFAULT_PLATFORM_STYLE, PLATFORM_STYLES, nodeSize } from "@/features/flows/canvas-style";

describe("canvas style (R1)", () => {
  it("n8n is the only and default style", () => {
    expect(PLATFORM_STYLES).toEqual(["n8n"]);
    expect(DEFAULT_PLATFORM_STYLE).toBe("n8n");
  });

  it("n8n tiles are 64 px wide and grow 16 px per handle beyond three", () => {
    expect(nodeSize("n8n", { inputs: 0, outputs: 1 })).toEqual({ width: 64, height: 64 });
    expect(nodeSize("n8n", { inputs: 1, outputs: 2 })).toEqual({ width: 64, height: 64 });
    expect(nodeSize("n8n", { inputs: 1, outputs: 3 })).toEqual({ width: 64, height: 64 });
    expect(nodeSize("n8n", { inputs: 1, outputs: 4 })).toEqual({ width: 64, height: 80 });
    expect(nodeSize("n8n", { inputs: 5, outputs: 1 })).toEqual({ width: 64, height: 96 });
  });
});
