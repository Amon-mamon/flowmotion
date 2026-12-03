import { cn } from "cn";
import { CircleCheckIcon, WrenchIcon } from "lucide-react";

import { Badge } from "@/components/ui/badge";
import { READINESS_LABEL } from "@/features/automation/services";
import type { ReadinessLevel } from "@/schemas/services";

/**
 * Readiness badge (design.md, Phase 3d): outlined, transparent, small icon
 * (decorative) then the text. Ready is neutral; Needs setup uses the accent.
 * Never the risk colours.
 */
export function ReadinessBadge({ level }: { level: ReadinessLevel }) {
  const ready = level === "ready";
  const Icon = ready ? CircleCheckIcon : WrenchIcon;
  return (
    <Badge
      data-readiness={level}
      variant="outline"
      className={cn(
        "rounded-lg bg-transparent",
        ready ? "border-border text-foreground" : "border-primary text-primary",
      )}
    >
      <Icon aria-hidden="true" />
      {READINESS_LABEL[level]}
    </Badge>
  );
}
