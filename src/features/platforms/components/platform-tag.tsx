import { cn } from "@/lib/utils";
import { PLATFORM_LABELS, type PlatformId } from "@/schemas/platform";

/**
 * Small outlined platform tag (design.md "Platforms (Phase 5a)"): the label as
 * text with a visually hidden "Platform: " prefix. Never the accent, never a logo.
 */
export function PlatformTag({ platform, className }: { platform: PlatformId; className?: string }) {
  return (
    <span
      data-platform-tag={platform}
      className={cn(
        "inline-flex shrink-0 items-center rounded-md border border-border px-1.5 py-0.5 text-xs leading-none text-muted-foreground",
        className,
      )}
    >
      <span className="sr-only">Platform: </span>
      {PLATFORM_LABELS[platform]}
    </span>
  );
}
