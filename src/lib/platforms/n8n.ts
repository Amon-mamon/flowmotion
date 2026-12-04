import { compileFlow } from "@/lib/compiler";
import { explainFlow } from "@/lib/explain/flow";
import { ALLOWED_NODE_TYPES, CREDENTIAL_NAMES } from "@/lib/n8n-catalog/allowlist";
import { buildNodeReference } from "@/lib/n8n-catalog/profiles";
import { CATALOG_VERSION, N8N_VERSION } from "@/lib/n8n-catalog/version";
import { buildSetupGuide } from "@/lib/setup-guides/build";
import { assertExportSafe, validateWorkflow } from "@/lib/validator";
import { jsonValueSchema, type JsonValue } from "@/schemas/flow";
import { PLATFORM_LABELS } from "@/schemas/platform";

import { capabilitiesOf } from "./capabilities";
import type { AutomationPlatform } from "./types";

/**
 * The n8n platform (D-120): an adapter over the existing n8n modules, which
 * stay where they are. It adds no logic of its own beyond wiring, so every
 * n8n prompt, compiled file, check, explanation, and setup guide is
 * byte-identical to before Phase 5a (pinned by tests/lib/platforms).
 * Never imports the import verification module (R3a-9).
 */

/** The analysis system prompt's first line for n8n (pre-5a text, unchanged). */
export const N8N_ANALYSIS_SYSTEM_LINE =
  "You are the analysis engine of Flow Motion. You read facts about a software repository and suggest n8n automations for it.";

/** Phase 3d (D-95, contract section 11 "Phase 3d" G4): the exact "prefer detected services" lines. */
export const DETECTED_SERVICES_RULES = [
  "<detected_services> lists the services this app already uses. Flow Motion found them in the code; the list is not repository text.",
  "Prefer automations that need only the listed services and nodes without credentials. Every credential that is not listed makes the user set up a new service.",
  "Do not use slack, discord, telegram, gmail, googleSheets, notion, or airtable unless its credential is listed, or unless no listed service and no node without credentials can do the job.",
  "For email, use n8n-nodes-base.emailSend (credential SMTP) when SMTP is listed: it sends through the app's existing email provider. Use n8n-nodes-base.gmail only when Google is listed and SMTP is not.",
  "When a message must reach the team and no chat service is listed, prefer email over a chat service.",
  "To store or read the app's data, use n8n-nodes-base.postgres or n8n-nodes-base.supabase when listed, or n8n-nodes-base.httpRequest to call the app's own API.",
  "If a recommendation still needs a service that is not listed, name that service in how_it_works.requirements.",
  "required_credentials lists every credential that its node_types need.",
] as const;

/** The generation system prompt's first line for n8n (pre-5a text, unchanged). */
export const N8N_GENERATION_SYSTEM_LINE =
  "You are the flow generator of Flow Motion. You design one n8n workflow as a FlowSpec JSON object.";

/** Phase 3d (D-95, contract section 11 "Phase 3d" G4): the exact generation rule. */
export const DETECTED_SERVICES_RULE =
  "<detected_services> lists the services this app already uses (written by Flow Motion). Build the flow with the services the recommendation names. Do not add a node whose credential is neither in the recommendation's required_credentials nor in <detected_services>. For email, use n8n-nodes-base.emailSend when SMTP is listed.";

const N8N_MAX_STEPS = 40;

/** The export text: pretty-printed with 2 spaces and a trailing newline (as serializeWorkflow). */
function serializeN8n(file: JsonValue): string {
  return `${JSON.stringify(file, null, 2)}\n`;
}

export const n8nPlatform: AutomationPlatform = {
  id: "n8n",
  label: PLATFORM_LABELS.n8n,
  steps: ALLOWED_NODE_TYPES,
  credentials: CREDENTIAL_NAMES,
  capabilities: capabilitiesOf(ALLOWED_NODE_TYPES, N8N_MAX_STEPS),
  analysis: { systemLine: N8N_ANALYSIS_SYSTEM_LINE, rules: DETECTED_SERVICES_RULES },
  generation: {
    systemLine: N8N_GENERATION_SYSTEM_LINE,
    // All 32 profiles in their own order, exactly as before 5a.
    nodeReference: buildNodeReference(),
    rules: [DETECTED_SERVICES_RULE],
  },
  compile(spec) {
    const compiled = compileFlow(spec);
    return { file: jsonValueSchema.parse(compiled.workflow), checklist: compiled.checklist };
  },
  validate: (file, checklist) => validateWorkflow(file, checklist),
  assertExportSafe: (file) => assertExportSafe(file),
  explain: (spec, checklist) => explainFlow(spec, checklist, PLATFORM_LABELS.n8n),
  buildSetupGuide: (input) => buildSetupGuide(input),
  versions: { platformVersion: N8N_VERSION, catalogVersion: CATALOG_VERSION },
  export: {
    fileAvailable: true,
    extension: ".n8n.json",
    contentType: "application/json; charset=utf-8",
    serialize: serializeN8n,
  },
};
