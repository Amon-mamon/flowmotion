import { NODE_TYPE_PREFIX, isAllowedNodeType } from "@/lib/n8n-catalog/allowlist";
import { NODE_PROFILES } from "@/lib/n8n-catalog/profiles";
import { PLATFORM_IDS, isLivePlatform, type PlatformSupport } from "@/schemas/platform";

import { PLATFORMS } from "./registry";
import type { AutomationPlatform, TriggerKind } from "./types";

/**
 * Phase 5a recommendation compatibility (D-128; docs/contract.md section 11
 * "Phase 5a" P5). Pure, runtime-neutral. Computed by our code from the
 * registry, never by the model. Every reason is built only from the fixed
 * words below, a CREDENTIAL_NAMES value, and a platform label; never from
 * recommendation, repo, or model text. A pre-check only: generation still
 * enforces the platform (F2, F1).
 */

/** The stored `trigger_kind` and `node_types` of a recommendation. */
export interface RecommendationShape {
  triggerKind: string;
  nodeTypes: readonly string[];
}

export type PlatformSupportResult = { supported: true } | { supported: false; reason: string };

const TRIGGER_REASONS: Readonly<Record<TriggerKind, string>> = {
  webhook: "Needs a webhook trigger",
  schedule: "Needs a schedule trigger",
  manual: "Needs a manual start",
};

const STEP_REASONS: ReadonlyMap<string, string> = new Map([
  [`${NODE_TYPE_PREFIX}if`, "Needs branching"],
  [`${NODE_TYPE_PREFIX}switch`, "Needs branching"],
  [`${NODE_TYPE_PREFIX}filter`, "Needs branching"],
  [`${NODE_TYPE_PREFIX}splitInBatches`, "Needs loops"],
  [`${NODE_TYPE_PREFIX}merge`, "Needs joining branches"],
  [`${NODE_TYPE_PREFIX}respondToWebhook`, "Needs a webhook reply"],
]);

/** Reason shown for any coming-soon platform (D-119, D-125). */
export const COMING_SOON_REASON = "Coming soon";

function isTriggerKind(value: string): value is TriggerKind {
  return value === "webhook" || value === "schedule" || value === "manual";
}

function stepReason(platform: AutomationPlatform, nodeType: string): string {
  const fixed = STEP_REASONS.get(nodeType);
  if (fixed !== undefined) return fixed;
  if (isAllowedNodeType(nodeType)) {
    const credential = NODE_PROFILES[nodeType].credential;
    if (credential !== null) return `Uses ${credential}, not available on ${platform.label}`;
  }
  return `Uses a step not available on ${platform.label}`;
}

/**
 * Checks in order; the first failure gives the reason: (1) the trigger kind,
 * (2) the first node type (stored order) outside `platform.steps`.
 */
export function platformSupportOf(platform: AutomationPlatform, rec: RecommendationShape): PlatformSupportResult {
  const { triggerKind } = rec;
  if (!isTriggerKind(triggerKind)) {
    return { supported: false, reason: `Uses a step not available on ${platform.label}` };
  }
  if (!platform.capabilities.triggers.includes(triggerKind)) {
    return { supported: false, reason: TRIGGER_REASONS[triggerKind] };
  }
  const steps: ReadonlySet<string> = new Set<string>(platform.steps);
  for (const nodeType of rec.nodeTypes) {
    if (!steps.has(nodeType)) return { supported: false, reason: stepReason(platform, nodeType) };
  }
  return { supported: true };
}

/** One entry per PLATFORM_IDS id, in that order; coming-soon platforms read "Coming soon". */
export function platformSupportList(rec: RecommendationShape): PlatformSupport[] {
  return PLATFORM_IDS.map((id): PlatformSupport => {
    if (!isLivePlatform(id)) return { platform: id, supported: false, reason: COMING_SOON_REASON };
    const result = platformSupportOf(PLATFORMS[id], rec);
    return result.supported
      ? { platform: id, supported: true, reason: null }
      : { platform: id, supported: false, reason: result.reason };
  });
}
