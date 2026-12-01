"use client";

import { cn } from "cn";

import { Button } from "@/components/ui/button";
import { ALL_CATEGORIES_LABEL, CATEGORY_LABEL } from "@/features/automation/copy";
import type { AutomationCategory } from "@/schemas/recommendation";

export type CategorySelection = AutomationCategory | "all";

export type CategoryCount = { category: AutomationCategory; count: number };

/**
 * Filter chips (design.md, Phase 3c): "All (N)" first, then one chip per
 * non-empty category in display order. Toggle buttons, exactly one selected.
 */
export function CategoryFilter({
  categories,
  selected,
  onSelect,
}: {
  categories: CategoryCount[];
  selected: CategorySelection;
  onSelect: (selection: CategorySelection) => void;
}) {
  const total = categories.reduce((sum, entry) => sum + entry.count, 0);
  const chips: { key: CategorySelection; label: string; count: number }[] = [
    { key: "all", label: ALL_CATEGORIES_LABEL, count: total },
    ...categories.map((entry) => ({
      key: entry.category,
      label: CATEGORY_LABEL[entry.category],
      count: entry.count,
    })),
  ];

  return (
    <div role="group" aria-label="Filter recommendations by category" className="flex flex-wrap gap-2">
      {chips.map((chip) => {
        const active = chip.key === selected;
        return (
          <Button
            key={chip.key}
            type="button"
            size="sm"
            variant="outline"
            aria-pressed={active}
            data-chip={chip.key}
            onClick={() => onSelect(chip.key)}
            className={cn(
              "rounded-full",
              active ? "border-primary text-primary" : "border-border text-muted-foreground",
            )}
          >
            {chip.label} ({chip.count})
          </Button>
        );
      })}
    </div>
  );
}
