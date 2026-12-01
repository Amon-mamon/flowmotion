import Link from "next/link";

import { FlowMark } from "@/components/shared/flow-mark";
import { cn } from "@/lib/utils";

export function Wordmark({ href = "/", className }: { href?: string; className?: string }) {
  return (
    <Link
      href={href}
      className={cn(
        "inline-flex items-center gap-2 rounded-lg font-semibold tracking-tight text-foreground",
        className,
      )}
    >
      <FlowMark />
      Flow Motion
    </Link>
  );
}
