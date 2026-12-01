import { layoutFlow } from "@/lib/compiler/layout";
import { nodeProfile } from "@/lib/n8n-catalog/profiles";
import type { NodeExplanation, NodeEffectKind } from "@/lib/n8n-catalog/profiles/types";
import type { FlowExplanation, FlowNeed, FlowStepExplanation, SetupChecklist } from "@/schemas/flow";
import type { FlowSpec, FlowSpecNode } from "@/schemas/flowspec";

/**
 * `explainFlow(spec, checklist)` (docs/contract.md section 11 "Phase 3c"
 * item 6, D-75): what a flow does, in plain words, built by code from the
 * stored FlowSpec and its checklist, never by a model. Pure and
 * deterministic. Throws when a node has no profile or invalid params; the
 * caller treats that like STORED_FLOW_UNREADABLE. Imported only by
 * src/server/flows/view.ts (and tests).
 */

const DETAIL_MAX = 1000;
const SUMMARY_MAX = 1000;
const NEEDS_MAX = 80;
const DEFAULT_ROLE = "A value to fill in";

class ExplainError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ExplainError";
  }
}

function cap(text: string, max: number): string {
  return text.length > max ? `${text.slice(0, max - 1)}…` : text;
}

function explainNode(node: FlowSpecNode): { explanation: NodeExplanation; isTrigger: boolean } {
  const profile = nodeProfile(node.nodeType);
  if (profile === undefined) throw new ExplainError("unknown node type");
  return { explanation: profile.explain(node.params), isTrigger: profile.isTrigger };
}

function joinLabels(labels: readonly string[]): string {
  return labels.join(", ");
}

function andList(parts: readonly string[]): string {
  if (parts.length <= 1) return parts[0] ?? "";
  return `${parts.slice(0, -1).join(", ")} and ${parts[parts.length - 1] ?? ""}`;
}

export function explainFlow(spec: FlowSpec, checklist: SetupChecklist): FlowExplanation {
  const explained = spec.nodes.map((node) => ({ node, ...explainNode(node) }));
  const trigger = explained.find((item) => item.isTrigger);
  if (trigger === undefined) throw new ExplainError("no trigger");

  // Steps: every other node once, in canvas order (column, then row).
  const positions = layoutFlow(spec.nodes, spec.edges);
  const ordered = explained
    .filter((item) => item !== trigger)
    .map((item) => ({ item, position: positions.get(item.node.key) ?? { x: 0, y: 0 } }))
    .sort((a, b) => a.position.x - b.position.x || a.position.y - b.position.y)
    .map(({ item }) => item);
  const steps: FlowStepExplanation[] = ordered.map((item, index) => ({
    position: index + 1,
    nodeKey: item.node.key,
    title: item.node.label,
    text: item.explanation.text,
  }));

  // Effects in step order, duplicates removed.
  const effects: Record<NodeEffectKind, string[]> = { sendsMessages: [], writesData: [], callsExternal: [] };
  for (const item of ordered) {
    const effect = item.explanation.effect;
    if (effect !== null && !effects[effect.kind].includes(effect.target)) effects[effect.kind].push(effect.target);
  }

  // Placeholder roles: first role for a token in step order, trigger first.
  const roles = new Map<string, string>();
  for (const item of [trigger, ...ordered]) {
    for (const entry of item.explanation.placeholders) {
      if (!roles.has(entry.token)) roles.set(entry.token, entry.role);
    }
  }

  const needs: FlowNeed[] = [
    ...checklist.credentials.map((credential) => ({
      kind: "credential" as const,
      label: credential.name,
      detail: cap(
        credential.usedBy.length === 0
          ? `Connect your ${credential.name} account in n8n.`
          : `Connect your ${credential.name} account in n8n on: ${joinLabels(credential.usedBy)}.`,
        DETAIL_MAX,
      ),
    })),
    ...checklist.placeholders.map((placeholder) => {
      const role = roles.get(placeholder.name) ?? DEFAULT_ROLE;
      return {
        kind: "placeholder" as const,
        label: placeholder.name,
        detail: cap(
          placeholder.usedBy.length === 0 ? `${role}.` : `${role}. Used by ${joinLabels(placeholder.usedBy)}.`,
          DETAIL_MAX,
        ),
      };
    }),
  ].slice(0, NEEDS_MAX);

  const count =
    steps.length === 0 ? "It has no further steps." : `It has ${steps.length} ${steps.length === 1 ? "step" : "steps"}.`;
  const parts = [
    ...(effects.sendsMessages.length > 0 ? ["sends messages"] : []),
    ...(effects.writesData.length > 0 ? ["writes data"] : []),
    ...(effects.callsExternal.length > 0 ? ["calls an API"] : []),
  ];
  const summary = cap(
    `${trigger.explanation.text} ${count}${parts.length > 0 ? ` It ${andList(parts)}.` : ""}`,
    SUMMARY_MAX,
  );

  return {
    summary,
    trigger: { nodeKey: trigger.node.key, title: trigger.node.label, text: trigger.explanation.text },
    steps,
    effects,
    needs,
  };
}
