"use client";

import { Handle, Position, type NodeProps } from "@xyflow/react";
import { KeyRoundIcon, ZapIcon } from "lucide-react";
import { Fragment } from "react";

import { ServiceLogo } from "@/features/flows/components/service-logo";
import { FLOW_COPY } from "@/features/flows/copy";
import {
  handleOffset,
  outputLabel,
  shortNodeType,
  sourceHandleId,
  targetHandleId,
  type FlowCanvasNode,
} from "@/features/flows/graph";
import { nodeSize } from "@/features/flows/canvas-style";
import { cn } from "@/lib/utils";
import { useFlowCanvasStore } from "@/stores/flow-canvas";

/**
 * n8n-style node (design.md "Canvas (n8n style)", D-111): a rounded-square
 * tile with the service logo, the name and short type under it, handle dots,
 * output labels beside the output dots, and a bolt on the trigger. Flow
 * Motion's palette only. The tile is a real button, so nodes are reachable
 * with Tab in graph order and Enter or Space opens the inspector. Every string
 * from the flow is rendered as plain text.
 */
export function N8nNode({ data }: NodeProps<FlowCanvasNode>) {
  const { node } = data;
  const { width, height } = nodeSize("n8n", node);
  const selected = useFlowCanvasStore((state) => state.selectedNodeKey === node.key);
  const selectNode = useFlowCanvasStore((state) => state.selectNode);

  return (
    <div className="relative" style={{ width, height }} data-node-key={node.key}>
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
        aria-haspopup="dialog"
        aria-expanded={selected}
        data-selected={selected ? "true" : undefined}
        data-trigger={node.isTrigger ? "true" : undefined}
        onClick={() => selectNode(node.key)}
        onKeyDown={(event) => {
          // Explicit so Enter and Space always open the inspector, whatever the canvas does with keys.
          if (event.key === "Enter" || event.key === " ") {
            event.preventDefault();
            selectNode(node.key);
          }
        }}
        className={cn(
          "nodrag nopan relative flex size-full cursor-pointer items-center justify-center rounded-xl bg-surface text-foreground transition-colors hover:bg-surface-2",
          node.isTrigger && "rounded-l-[32px]",
          selected ? "border-2 border-primary" : "border border-border-hover",
        )}
      >
        {/* Name first, so the accessible name starts with the label. */}
        <span className="absolute top-full left-1/2 mt-2 flex w-36 -translate-x-1/2 flex-col items-center gap-0.5 text-center">
          <span className="line-clamp-2 text-xs font-medium break-words text-foreground">{node.label}</span>
          <span className="w-full truncate font-mono text-[11px] text-muted-foreground">
            {shortNodeType(node.nodeType)}
          </span>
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
