"use client";

import { createContext, useContext, useRef, type KeyboardEvent, type ReactNode } from "react";

import { FLOW_COPY, setupTabAriaLabel } from "@/features/flows/copy";
import { cn } from "@/lib/utils";

/**
 * Flow page tabs (docs/design.md "Flow page", Phase 3d, D-98): a WAI-ARIA tab
 * list with "Overview" and "Setup guide", no new component library. Only the
 * selected tab is in the tab order; Left / Right move and select, Home / End
 * jump.
 */

export type FlowTab = "overview" | "setup";

const TABS: readonly FlowTab[] = ["overview", "setup"];

/**
 * Lets the review dialog's "Open the full setup guide" select the tab without
 * passing a callback through the export panel.
 */
const SetupTabContext = createContext<(() => void) | null>(null);

export function SetupTabProvider({ onOpenSetup, children }: { onOpenSetup: () => void; children: ReactNode }) {
  return <SetupTabContext.Provider value={onOpenSetup}>{children}</SetupTabContext.Provider>;
}

export function useOpenSetupTab(): (() => void) | null {
  return useContext(SetupTabContext);
}

export function FlowTabs({
  value,
  onChange,
  setup,
}: {
  value: FlowTab;
  onChange: (tab: FlowTab) => void;
  /** Done and total step counts, or null when the flow has no setup guide. */
  setup: { done: number; total: number } | null;
}) {
  const refs = useRef<Array<HTMLButtonElement | null>>([]);
  const setupCount = setup !== null && setup.total > 0 ? setup : null;

  const select = (index: number) => {
    const tab = TABS[index];
    if (tab === undefined) return;
    onChange(tab);
    refs.current[index]?.focus();
  };

  const onKeyDown = (event: KeyboardEvent<HTMLButtonElement>, index: number) => {
    let next: number | null = null;
    switch (event.key) {
      case "ArrowRight":
        next = (index + 1) % TABS.length;
        break;
      case "ArrowLeft":
        next = (index - 1 + TABS.length) % TABS.length;
        break;
      case "Home":
        next = 0;
        break;
      case "End":
        next = TABS.length - 1;
        break;
      default:
        return;
    }
    event.preventDefault();
    select(next);
  };

  return (
    <div role="tablist" aria-label={FLOW_COPY.tabsLabel} className="flex items-center gap-1 border-b border-border">
      {TABS.map((tab, index) => {
        const selected = tab === value;
        return (
          <button
            key={tab}
            ref={(element) => {
              refs.current[index] = element;
            }}
            type="button"
            role="tab"
            id={`flow-tab-${tab}`}
            aria-selected={selected}
            aria-controls={selected ? `flow-panel-${tab}` : undefined}
            aria-label={tab === "setup" && setupCount !== null ? setupTabAriaLabel(setupCount.done, setupCount.total) : undefined}
            tabIndex={selected ? 0 : -1}
            onClick={() => onChange(tab)}
            onKeyDown={(event) => onKeyDown(event, index)}
            className={cn(
              "-mb-px inline-flex items-center gap-2 border-b-2 px-3 py-2 text-sm whitespace-nowrap",
              selected
                ? "border-primary text-foreground"
                : "border-transparent text-muted-foreground hover:text-foreground",
            )}
          >
            <span>{tab === "overview" ? FLOW_COPY.overviewTab : FLOW_COPY.setupGuideTab}</span>
            {tab === "setup" && setupCount !== null ? (
              <span className="text-xs text-muted-foreground tabular-nums" data-testid="setup-tab-count">
                {setupCount.done}/{setupCount.total}
              </span>
            ) : null}
          </button>
        );
      })}
    </div>
  );
}
