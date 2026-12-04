import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { LevelBadge, TestProblemsBadge } from "@/features/flows/components/level-badge";

describe("LevelBadge (design.md, Phase 4)", () => {
  it("valid: outlined in the accent with a check icon and the text", () => {
    const { container } = render(<LevelBadge level="valid" />);
    const badge = container.querySelector("[data-level=valid]") as HTMLElement;
    expect(badge.textContent).toBe("Valid");
    expect(badge.className).toContain("border-primary");
    expect(badge.className).toContain("text-primary");
    expect(badge.className).toContain("bg-transparent");
    expect(badge.className).toContain("rounded-lg");
    const icon = badge.querySelector("svg") as SVGElement;
    expect(icon).not.toBeNull();
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText("Valid")).toBeInTheDocument();
  });

  it("simulated: filled accent with black text and a double-check icon", () => {
    const { container } = render(<LevelBadge level="simulated" />);
    const badge = container.querySelector("[data-level=simulated]") as HTMLElement;
    expect(badge.textContent).toBe("Simulated");
    expect(badge.className).toContain("bg-primary");
    expect(badge.className).toContain("text-primary-foreground");
    const icon = badge.querySelector("svg") as SVGElement;
    expect(icon).not.toBeNull();
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText("Simulated")).toBeInTheDocument();
  });

  it("compact: outlined, 6 px radius; valid muted, simulated accent", () => {
    const { container, unmount } = render(<LevelBadge level="valid" compact />);
    const valid = container.querySelector("[data-level=valid]") as HTMLElement;
    expect(valid.className).toContain("rounded-md");
    expect(valid.className).toContain("border-border");
    expect(valid.className).toContain("text-muted-foreground");
    expect(valid.className).toContain("bg-transparent");
    unmount();

    const second = render(<LevelBadge level="simulated" compact />);
    const simulated = second.container.querySelector("[data-level=simulated]") as HTMLElement;
    expect(simulated.className).toContain("rounded-md");
    expect(simulated.className).toContain("border-primary");
    expect(simulated.className).toContain("text-primary");
    expect(simulated.className).toContain("bg-transparent");
  });
});

describe("TestProblemsBadge (design.md, Phase 4)", () => {
  it("shows the exact tag with an alert icon in the accent", () => {
    const { container } = render(<TestProblemsBadge />);
    const badge = container.querySelector("[data-test-problems]") as HTMLElement;
    expect(badge.textContent).toBe("Test found problems");
    expect(badge.className).toContain("text-primary");
    const icon = badge.querySelector("svg") as SVGElement;
    expect(icon).not.toBeNull();
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(screen.getByText("Test found problems")).toBeInTheDocument();
  });
});
