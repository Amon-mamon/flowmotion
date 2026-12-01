import { cn } from "@/lib/utils";

/**
 * Flow Motion mark (owner request 2026-12-01): two nodes joined by a line,
 * the "Flow → Motion" idea of the wordmark as an icon. The first node is the
 * solid accent square used across the brand; the second is outlined.
 * Decorative: always aria-hidden, the accessible name comes from its parent.
 */
export function FlowMark({ className }: { className?: string }) {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      viewBox="0 0 24 24"
      fill="none"
      data-flow-mark=""
      className={cn("size-5 shrink-0", className)}
    >
      <rect x="2" y="3" width="8" height="8" rx="2" fill="var(--fm-accent)" />
      <path
        d="M10 7 H13 a3 3 0 0 1 3 3 V13"
        stroke="var(--fm-accent)"
        strokeWidth="1.75"
        strokeLinecap="round"
      />
      <rect x="12" y="13" width="8" height="8" rx="2" stroke="currentColor" strokeWidth="1.75" />
    </svg>
  );
}
