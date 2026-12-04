import type { SimpleIcon } from "simple-icons";
import {
  siAirtable,
  siDiscord,
  siGithub,
  siGmail,
  siGooglesheets,
  siNotion,
  siPostgresql,
  siSupabase,
  siTelegram,
} from "simple-icons";

import { shortNodeType } from "@/features/flows/node-type";
import type { TIER1_NODE_NAMES, TIER2_NODE_NAMES } from "@/lib/n8n-catalog/allowlist";

/** Short name of an allowed node type ("gmail", "if", …). */
export type NodeShortName = (typeof TIER1_NODE_NAMES)[number] | (typeof TIER2_NODE_NAMES)[number];

/**
 * Service logo per allowed node (contract section 11 "Phase 4b" R2, D-112).
 * Named imports only, so only these nine icons are bundled. `null` falls back
 * to the lucide icon from `NodeIcon`: Slack (not in simple-icons 16.38.0),
 * generic SMTP email, HTTP Request, and every core node.
 */
export const SERVICE_LOGO: Readonly<Record<NodeShortName, SimpleIcon | null>> = {
  manualTrigger: null,
  webhook: null,
  scheduleTrigger: null,
  respondToWebhook: null,
  if: null,
  switch: null,
  filter: null,
  set: null,
  merge: null,
  splitInBatches: null,
  splitOut: null,
  aggregate: null,
  sort: null,
  limit: null,
  removeDuplicates: null,
  renameKeys: null,
  dateTime: null,
  wait: null,
  noOp: null,
  stopAndError: null,
  httpRequest: null,
  emailSend: null,
  slack: null,
  discord: siDiscord,
  telegram: siTelegram,
  gmail: siGmail,
  googleSheets: siGooglesheets,
  notion: siNotion,
  airtable: siAirtable,
  github: siGithub,
  postgres: siPostgresql,
  supabase: siSupabase,
};

/** Logo for a full or short node type, or null (fallback icon). Unknown types return null. */
export function serviceLogo(nodeType: string): SimpleIcon | null {
  const short = shortNodeType(nodeType);
  return Object.hasOwn(SERVICE_LOGO, short) ? SERVICE_LOGO[short as NodeShortName] : null;
}
