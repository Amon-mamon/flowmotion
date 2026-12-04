import { CREDENTIAL_NAMES, NODE_TYPE_PREFIX, type AllowedNodeType, type CredentialName } from "@/lib/n8n-catalog/allowlist";
import { NODE_PROFILES } from "@/lib/n8n-catalog/profiles";

import type { PlatformCapabilities, TriggerKind } from "./types";

/**
 * Capabilities derived from a step catalog (D-121). Pure. A platform entry's
 * `capabilities` must equal `capabilitiesOf(steps, maxSteps)` (test).
 */

const TRIGGER_STEPS: readonly (readonly [TriggerKind, string])[] = [
  ["webhook", `${NODE_TYPE_PREFIX}webhook`],
  ["schedule", `${NODE_TYPE_PREFIX}scheduleTrigger`],
  ["manual", `${NODE_TYPE_PREFIX}manualTrigger`],
];

const BRANCHING_STEPS = ["if", "switch", "filter"].map((name) => `${NODE_TYPE_PREFIX}${name}`);

export function capabilitiesOf(steps: readonly AllowedNodeType[], maxSteps: number): PlatformCapabilities {
  const has = new Set<string>(steps);
  return {
    triggers: TRIGGER_STEPS.filter(([, type]) => has.has(type)).map(([kind]) => kind),
    branching: BRANCHING_STEPS.some((type) => has.has(type)),
    loops: has.has(`${NODE_TYPE_PREFIX}splitInBatches`),
    merge: has.has(`${NODE_TYPE_PREFIX}merge`),
    respondToCaller: has.has(`${NODE_TYPE_PREFIX}respondToWebhook`),
    maxSteps,
  };
}

/** The credentials of the steps' profiles, CREDENTIAL_NAMES order (P2). */
export function credentialsOf(steps: readonly AllowedNodeType[]): CredentialName[] {
  const used = new Set<string>();
  for (const step of steps) {
    const credential = NODE_PROFILES[step].credential;
    if (credential !== null) used.add(credential);
  }
  return CREDENTIAL_NAMES.filter((name) => used.has(name));
}

const TRIGGER_WORDS: Readonly<Record<TriggerKind, string>> = {
  webhook: "a webhook",
  schedule: "a schedule",
  manual: "hand",
};

/** The full step cap of the FlowSpec (F1); a lower cap adds a limit line. */
const FLOWSPEC_MAX_STEPS = 40;

/**
 * The capability limit lines (P3), exact copy; a line is added only when its
 * capability is missing, so n8n adds none. Shared by the analysis and the
 * generation prompts.
 */
export function capabilityLimitLines(platform: { label: string; capabilities: PlatformCapabilities }): string[] {
  const { label, capabilities } = platform;
  const lines: string[] = [];
  for (const kind of ["webhook", "schedule", "manual"] as const) {
    if (!capabilities.triggers.includes(kind)) {
      lines.push(`${label} cannot start an automation by ${TRIGGER_WORDS[kind]}; never use trigger_kind "${kind}".`);
    }
  }
  if (!capabilities.branching) {
    lines.push(`${label} automations here have no branches; recommend only automations whose steps run one after another.`);
  }
  if (!capabilities.loops) lines.push(`${label} automations here cannot loop over items in batches.`);
  if (!capabilities.merge) lines.push(`${label} automations here cannot join two branches back together.`);
  if (!capabilities.respondToCaller) lines.push(`${label} automations here cannot answer the caller of a webhook.`);
  if (capabilities.maxSteps < FLOWSPEC_MAX_STEPS) lines.push(`Each automation has at most ${capabilities.maxSteps} steps.`);
  return lines;
}
