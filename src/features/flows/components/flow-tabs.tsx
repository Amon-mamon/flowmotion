"use client";

import { createContext, useContext, useRef, type KeyboardEvent, type ReactNode } from "react";

import { FLOW_COPY, setupTabAriaLabel } from "@/features/flows/copy";
import { cn } from "@/lib/utils";

/**
 * Flow page tabs (docs/design.md "Flow page", Phase 3d/4, D-98): a WAI-ARIA tab
 * list with "Overview", "Test" and "Setup guide", no new component library.
 * Only the selected tab is in the tab order; Left / Right move and select,
 * Home / End jump.
 */

export type FlowTab = "overview" | "test" | "setup";

const TABS: readonly FlowTab[] = ["overview", "test", "setup"];

/**
 * Lets the header's "See the test" button and the review dialog's "Open the
 * full setup guide" select a tab without passing a callback through every
 * component.
 */
const FlowTabContext = createContext<((tab: FlowTab) => void) | null>(null);

export function FlowTabProvider({
  onSelectTab,
  children,
}: {
  onSelectTab: (tab: FlowTab) => void;
  children: ReactNode;
}) {
  return <FlowTabContext.Provider value={onSelectTab}>{children}</FlowTabContext.Provider>;
}

export function useSelectFlowTab(): ((tab: FlowTab) => void) | null {
  return useContext(FlowTabContext);
}

export function useOpenSetupTab(): (() => void) | null {
  const select = useSelectFlowTab();
  return select === null ? null : () => select("setup");
}

export function useOpenTestTab(): (() => void) | null {
  const select = useSelectFlowTab();
  return select === null ? null : () => select("test");
}

/** Kept for the review dialog's test harness; same store as `FlowTabProvider`. */
export function SetupTabProvider({ onOpenSetup, children }: { onOpenSetup: () => void; children: ReactNode }) {
  return (
    <FlowTabProvider
      onSelectTab={(tab) => {
        if (tab === "setup") onOpenSetup();
      }}
    >
      {children}
    </FlowTabProvider>
  );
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
            <span>
              {tab === "overview"
                ? FLOW_COPY.overviewTab
                : tab === "test"
                  ? FLOW_COPY.testTab
                  : FLOW_COPY.setupGuideTab}
            </span>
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
