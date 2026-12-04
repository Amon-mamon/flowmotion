"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import { CheckIcon, KeyRoundIcon, OctagonIcon, XIcon, ZapIcon } from "lucide-react";
import { Fragment } from "react";

import { ServiceLogo } from "@/features/flows/components/service-logo";
import { FLOW_COPY, runStateSrText } from "@/features/flows/copy";
import {
  handleOffset,
  outputLabel,
  shortNodeType,
  sourceHandleId,
  targetHandleId,
  type FlowCanvasNode,
} from "@/features/flows/graph";
import { nodeSize } from "@/features/flows/canvas-style";
import type { NodeRunState } from "@/features/flows/replay/machine";
import { cn } from "@/lib/utils";
import { useFlowCanvasStore } from "@/stores/flow-canvas";

/** Replay badge at the tile's top-right corner (design.md "Test replay"); decorative, the sr-only word carries it. */
function RunBadge({ state }: { state: NodeRunState }) {
  if (state !== "passed" && state !== "failed" && state !== "stopped") return null;
  const Icon = state === "passed" ? CheckIcon : state === "failed" ? XIcon : OctagonIcon;
  return (
    <span
      aria-hidden="true"
      data-run-badge={state}
      className={cn(
        "fm-replay-badge absolute -top-1.5 -right-1.5 flex size-[18px] items-center justify-center rounded-full border",
        state === "failed"
          ? "border-primary bg-primary text-primary-foreground"
          : "border-foreground bg-surface text-foreground",
      )}
    >
      <Icon className="size-3" strokeWidth={2.5} />
    </span>
  );
}

/**
 * n8n-style node (design.md "Canvas (n8n style)", D-111): a rounded-square
 * tile with the service logo, the name and short type under it, handle dots,
 * output labels beside the output dots, and a bolt on the trigger. Flow
 * Motion's palette only. The tile is a real button, so nodes are reachable
 * with Tab in graph order and Enter or Space opens the inspector. Every string
 * from the flow is rendered as plain text.
 *
 * In replay mode (`data.replay`, OC-23) the tile shows its run state
 * (`data-run-state`, sr-only word, glow, badge, faded) and a click or Enter /
 * Space calls `onSelect` instead of opening the inspector.
 */
export function N8nNode({ data }: NodeProps<FlowCanvasNode>) {
  const { node, replay } = data;
  const { width, height } = nodeSize("n8n", node);
  const inspectorSelected = useFlowCanvasStore((state) => state.selectedNodeKey === node.key);
  const selectNode = useFlowCanvasStore((state) => state.selectNode);
  const runState = replay?.visual.state;
  const current = replay?.visual.current ?? false;
  const selected = replay === undefined && inspectorSelected;
  const accentBorder = selected || runState === "running" || runState === "failed";
  const activate = () => (replay === undefined ? selectNode(node.key) : replay.onSelect(node.key));
  const srWord = runState === undefined ? null : runStateSrText(runState);

  return (
    <div
      className={cn("relative transition-opacity duration-150", runState === "faded" && "opacity-35")}
      style={{ width, height }}
      data-node-key={node.key}
      data-run-state={runState}
    >
      {Array.from({ length: node.inputs }, (_, i) => (
        <Handle
          key={targetHandleId(i)}
          id={targetHandleId(i)}
          type="target"
          position={Position.Left}
          isConnectable={false}
          className="fm-n8n-handle"
          style={{ top: handleOffset(i, node.inputs, height) }}
        />
      ))}
      <button
        type="button"
        aria-haspopup={replay === undefined ? "dialog" : undefined}
        aria-expanded={replay === undefined ? selected : undefined}
        aria-current={current ? "step" : undefined}
        data-selected={selected ? "true" : undefined}
        data-current={current ? "true" : undefined}
        data-trigger={node.isTrigger ? "true" : undefined}
        onClick={activate}
        onKeyDown={(event) => {
          // Explicit so Enter and Space always act, whatever the canvas does with keys.
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            activate();
          }
        }}
        className={cn(
          "nodrag nopan relative flex size-full cursor-pointer items-center justify-center rounded-xl bg-surface text-foreground transition-colors hover:bg-surface-2",
          node.isTrigger && "rounded-l-[32px]",
          accentBorder ? "border-2 border-primary" : "border border-border-hover",
          runState === "running" && "fm-replay-running",
          current && "outline-2 outline-offset-2 outline-primary outline-solid",
        )}
      >
        {/* Name first, so the accessible name starts with the label. */}
        <span className="absolute top-full left-1/2 mt-2 flex w-36 -translate-x-1/2 flex-col items-center gap-0.5 text-center">
          <span className="line-clamp-2 text-xs font-medium break-words text-foreground">{node.label}</span>
          <span className="w-full truncate font-mono text-[11px] text-muted-foreground">
            {shortNodeType(node.nodeType)}
          </span>
          {runState === "failed" ? (
            // Visible word for sighted users; the sr-only word below carries it for screen readers.
            <span aria-hidden="true" data-run-problem="true" className="text-[11px] leading-4 text-primary">
              {FLOW_COPY.stepProblem}
            </span>
          ) : null}
        </span>
        <ServiceLogo
          nodeType={node.nodeType}
          className="size-8 shrink-0 text-foreground"
          fallbackClassName="size-7 shrink-0 text-primary"
        />
        {node.isTrigger ? (
          <>
            <span
              aria-hidden="true"
              data-trigger-bolt="true"
              className="absolute top-1/2 left-0 flex size-5 -translate-x-1/2 -translate-y-1/2 items-center justify-center rounded-full border border-primary bg-background"
            >
              <ZapIcon className="size-3 text-primary" />
            </span>
            <span className="sr-only">{FLOW_COPY.triggerSr}</span>
          </>
        ) : null}
        {node.credential !== null ? (
          <span className="absolute right-1 bottom-1 text-muted-foreground" data-needs-credential="true">
            <KeyRoundIcon aria-hidden="true" className="size-3.5" />
            <span className="sr-only">{FLOW_COPY.needsCredentialSr}</span>
          </span>
        ) : null}
        {runState === undefined ? null : <RunBadge state={runState} />}
        {srWord === null ? null : (
          <span className="sr-only" data-run-sr="true">
            {srWord}
          </span>
        )}
      </button>
      {Array.from({ length: node.outputs }, (_, i) => {
        const label = outputLabel(node, i);
        const top = handleOffset(i, node.outputs, height);
        return (
          <Fragment key={sourceHandleId(i)}>
            <Handle
              id={sourceHandleId(i)}
              type="source"
              position={Position.Right}
              isConnectable={false}
              className="fm-n8n-handle"
              style={{ top }}
            />
            {label === undefined ? null : (
              <span
                data-output-label={i}
                title={label}
                className="absolute max-w-24 -translate-y-1/2 truncate text-[11px] leading-4 text-muted-foreground"
                // 6 px right of the 8 px dot that is centred on the tile edge.
                style={{ top, left: width + 10 }}
              >
                {label}
              </span>
            )}
          </Fragment>
        );
      })}
    </div>
  );
}
