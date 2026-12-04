import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

/* R5a-8 (a): the replay canvas gets the flow's platform style, like the Overview canvas. */
vi.mock("@/features/flows/components/flow-canvas", () => ({
  FlowCanvas: ({ style }: { style?: string }) => <div data-testid="canvas" data-style={style ?? "none"} />,
}));

import { TestReplay } from "@/features/flows/components/test-replay";
import { replayIfFlow, replayIfRun } from "@/features/flows/fixtures";
import { canvasStyleFor } from "@/features/platforms/platforms";

describe("TestReplay canvas style (R5a-8)", () => {
  it("passes the style for the flow's platform", () => {
    expect(replayIfFlow.platform).toBe("n8n");
    render(<TestReplay flow={replayIfFlow} run={replayIfRun} />);
    expect(screen.getByTestId("canvas")).toHaveAttribute("data-style", canvasStyleFor("n8n"));
  });

  it("a platform that is not live gets the default style, not no style", () => {
    render(<TestReplay flow={{ ...replayIfFlow, platform: "make" }} run={replayIfRun} />);
    expect(screen.getByTestId("canvas")).toHaveAttribute("data-style", canvasStyleFor("make"));
  });
});
