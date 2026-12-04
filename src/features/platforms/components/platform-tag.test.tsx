import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlatformTag } from "@/features/platforms/components/platform-tag";

describe("PlatformTag (Phase 5a)", () => {
  it.each([
    ["n8n", "n8n"],
    ["make", "Make"],
    ["activepieces", "Activepieces"],
    ["zapier", "Zapier"],
  ] as const)("%s shows its label with the hidden prefix", (platform, label) => {
    const { container } = render(<PlatformTag platform={platform} />);
    const tag = container.querySelector(`[data-platform-tag="${platform}"]`) as HTMLElement;
    expect(tag.textContent).toBe(`Platform: ${label}`);
    expect(screen.getByText("Platform:")).toHaveClass("sr-only");
  });

  it("is outlined and muted, never the accent", () => {
    const { container } = render(<PlatformTag platform="n8n" />);
    const tag = container.firstElementChild as HTMLElement;
    expect(tag.className).toContain("border-border");
    expect(tag.className).toContain("text-muted-foreground");
    expect(tag.className).not.toMatch(/primary|accent/);
  });
});
