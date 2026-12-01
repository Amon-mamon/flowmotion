import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { CategoryBadge } from "@/features/automation/components/category-badge";
import { SizeBadge } from "@/features/automation/components/size-badge";
import { CATEGORY_LABEL, SIZE_LABEL } from "@/features/automation/copy";
import { AUTOMATION_CATEGORIES, AUTOMATION_SIZES } from "@/schemas/recommendation";

describe("CategoryBadge (design.md, Phase 3c)", () => {
  it.each(AUTOMATION_CATEGORIES.map((category) => [category, CATEGORY_LABEL[category]] as const))(
    "%s shows %s",
    (category, label) => {
      const { container } = render(<CategoryBadge category={category} />);
      const badge = container.querySelector(`[data-category="${category}"]`) as HTMLElement;
      expect(badge.textContent).toBe(label);
      expect(badge.className).toContain("bg-surface-2");
      expect(badge.className).toContain("text-muted-foreground");
      expect(badge.className).toContain("rounded-lg");
      // No accent or risk colour, no visible border.
      expect(badge.className).not.toMatch(/risk-|text-primary|border-primary|border-border/);
    },
  );
});

describe("SizeBadge (design.md, Phase 3c)", () => {
  it.each([
    ["quick", "Quick", 1],
    ["standard", "Standard", 2],
    ["advanced", "Advanced", 3],
  ] as const)("%s shows %s with %i filled bar(s)", (size, label, filled) => {
    const { container } = render(<SizeBadge size={size} />);
    const badge = container.querySelector(`[data-size="${size}"]`) as HTMLElement;
    expect(badge.textContent).toBe(label);
    expect(badge.className).toContain("border-border");
    expect(badge.className).toContain("bg-transparent");
    expect(badge.className).toContain("text-foreground");
    const icon = badge.querySelector("[data-size-bars]") as SVGElement;
    expect(icon.getAttribute("aria-hidden")).toBe("true");
    expect(icon.getAttribute("data-size-bars")).toBe(String(filled));
    expect(icon.querySelectorAll("rect")).toHaveLength(3);
    expect(icon.querySelectorAll("rect.text-foreground")).toHaveLength(filled);
  });

  it("covers every size label", () => {
    expect(AUTOMATION_SIZES.map((size) => SIZE_LABEL[size])).toEqual(["Quick", "Standard", "Advanced"]);
  });

  it("is distinct from the category badge and uses no risk or accent colour", () => {
    const { container } = render(<SizeBadge size="advanced" />);
    const badge = container.querySelector("[data-size=advanced]") as HTMLElement;
    expect(badge.className).not.toMatch(/risk-|text-primary|border-primary/);
    expect(screen.getByText("Advanced")).toBeInTheDocument();
  });
});
