import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { ReadinessBadge } from "@/features/automation/components/readiness-badge";

describe("ReadinessBadge (design.md, Phase 3d)", () => {
  it("ready: neutral outline, check icon, 'Ready'", () => {
    const { container } = render(<ReadinessBadge level="ready" />);
    const badge = container.querySelector("[data-readiness=ready]") as HTMLElement;
    expect(badge.textContent).toBe("Ready");
    expect(badge.className).toContain("border-border");
    expect(badge.className).toContain("text-foreground");
    expect(badge.className).toContain("bg-transparent");
    expect(badge.className).toContain("rounded-lg");
    const icon = badge.querySelector("svg") as SVGElement;
    expect(icon).not.toBeNull();
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(icon.getAttribute("class") ?? "").not.toContain("text-primary");
    expect(screen.getByText("Ready")).toBeInTheDocument();
  });

  it("needs setup: accent outline, wrench icon, 'Needs setup'", () => {
    const { container } = render(<ReadinessBadge level="needs_setup" />);
    const badge = container.querySelector("[data-readiness=needs_setup]") as HTMLElement;
    expect(badge.textContent).toBe("Needs setup");
    expect(badge.className).toContain("border-primary");
    expect(badge.className).toContain("text-primary");
    expect(badge.className).toContain("bg-transparent");
    const icon = badge.querySelector("svg") as SVGElement;
    expect(icon).not.toBeNull();
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText("Needs setup")).toBeInTheDocument();
  });

  it("uses no risk colour token", () => {
    for (const level of ["ready", "needs_setup"] as const) {
      const { container, unmount } = render(<ReadinessBadge level={level} />);
      const badge = container.querySelector(`[data-readiness=${level}]`) as HTMLElement;
      expect(badge.className).not.toMatch(/risk-/);
      unmount();
    }
  });
});
