import { Badge } from "@/components/ui/badge";
import { CATEGORY_LABEL } from "@/features/automation/copy";
import type { AutomationCategory } from "@/schemas/recommendation";

/** Category badge (design.md, Phase 3c): --surface-2 fill, no border, muted text, label only. */
export function CategoryBadge({ category }: { category: AutomationCategory }) {
  return (
    <Badge
      data-category={category}
      variant="secondary"
      className="rounded-lg border-transparent bg-surface-2 text-muted-foreground"
    >
      {CATEGORY_LABEL[category]}
    </Badge>
  );
}
