import { NODE_TYPE_PREFIX, type AllowedNodeType } from "@/lib/n8n-catalog/allowlist";
import { buildNodeReference } from "@/lib/n8n-catalog/profiles";
import { capabilitiesOf, credentialsOf, getPlatform, type AutomationPlatform } from "@/lib/platforms";

/**
 * TEST ONLY (Phase 5a B7): a restricted platform implementing
 * `AutomationPlatform`, used to prove the platform plumbing. Never in src/.
 * No webhook trigger, no branches, no loops, no merge, no reply to caller,
 * at most 5 steps, and only the Slack and SMTP credentials.
 */
const STEPS: AllowedNodeType[] = ["scheduleTrigger", "manualTrigger", "set", "httpRequest", "slack", "emailSend"].map(
  (name) => `${NODE_TYPE_PREFIX}${name}` as AllowedNodeType,
);

const n8n = getPlatform("n8n");

export const restrictedPlatform: AutomationPlatform = {
  ...n8n,
  label: "Restricto",
  steps: STEPS,
  credentials: credentialsOf(STEPS),
  capabilities: capabilitiesOf(STEPS, 5),
  analysis: { systemLine: "You are the analysis engine of Flow Motion for Restricto.", rules: ["Restricto rule A."] },
  generation: {
    systemLine: "You are the flow generator of Flow Motion for Restricto.",
    nodeReference: buildNodeReference(STEPS),
    rules: ["Restricto generation rule."],
  },
};
