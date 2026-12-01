"use client";

import type { ReactNode } from "react";

import { FLOW_COPY } from "@/features/flows/copy";
import type { FlowExplanation } from "@/schemas/flow";
import { cn } from "@/lib/utils";
import { useFlowCanvasStore } from "@/stores/flow-canvas";

function Label({ children }: { children: ReactNode }) {
  return <p className="text-xs font-medium text-muted-foreground">{children}</p>;
}

/**
 * "How this automation works" panel (design.md, Phase 3c): the summary, the
 * trigger, and the numbered steps. Each row selects its node through the same
 * canvas store the node cards use, so the inspector opens and the canvas
 * centers on it. Every value is plain text.
 */
export function FlowExplanationPanel({ explanation }: { explanation: FlowExplanation }) {
  const selectedNodeKey = useFlowCanvasStore((state) => state.selectedNodeKey);
  const selectNode = useFlowCanvasStore((state) => state.selectNode);

  const rowClass = (nodeKey: string) =>
    cn(
      "flex w-full flex-col gap-0.5 border-l-2 py-1.5 pl-3 text-left transition-colors hover:bg-secondary",
      selectedNodeKey === nodeKey ? "border-primary" : "border-transparent",
    );

  return (
    <section
      aria-labelledby="explanation-heading"
      className="flex flex-col gap-4 rounded-xl border border-border bg-card p-5"
      data-testid="flow-explanation"
    >
      <h2 id="explanation-heading" className="text-lg font-semibold">
        {FLOW_COPY.explanationHeading}
      </h2>
      <p className="text-sm break-words">{explanation.summary}</p>

      <div className="flex flex-col gap-1">
        <Label>{FLOW_COPY.startsWhen}</Label>
        <button
          type="button"
          onClick={() => selectNode(explanation.trigger.nodeKey)}
          data-explanation-node-key={explanation.trigger.nodeKey}
          data-selected={selectedNodeKey === explanation.trigger.nodeKey ? "true" : undefined}
          aria-current={selectedNodeKey === explanation.trigger.nodeKey ? "true" : undefined}
          aria-haspopup="dialog"
          className={rowClass(explanation.trigger.nodeKey)}
        >
          <span className="text-sm font-medium break-words">{explanation.trigger.title}</span>
          <span className="text-sm text-muted-foreground break-words">{explanation.trigger.text}</span>
        </button>
      </div>

      <div className="flex flex-col gap-1">
        <Label>{FLOW_COPY.stepsLabel}</Label>
        {explanation.steps.length === 0 ? (
          <p className="text-sm text-muted-foreground">{FLOW_COPY.noSteps}</p>
        ) : (
          <ol className="flex flex-col">
            {explanation.steps.map((step) => (
              <li key={step.nodeKey}>
                <button
                  type="button"
                  onClick={() => selectNode(step.nodeKey)}
                  data-explanation-node-key={step.nodeKey}
                  data-selected={selectedNodeKey === step.nodeKey ? "true" : undefined}
                  aria-current={selectedNodeKey === step.nodeKey ? "true" : undefined}
                  aria-haspopup="dialog"
                  className={rowClass(step.nodeKey)}
                >
                  <span className="text-sm font-medium break-words">
                    {step.position}. {step.title}
                  </span>
                  <span className="text-sm text-muted-foreground break-words">{step.text}</span>
                </button>
              </li>
            ))}
          </ol>
        )}
      </div>

      <p className="text-xs text-muted-foreground">{FLOW_COPY.explanationFooter}</p>
    </section>
  );
}
