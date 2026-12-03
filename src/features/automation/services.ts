import {
  CircleDotIcon,
  DatabaseIcon,
  DatabaseZapIcon,
  HashIcon,
  MailIcon,
  MessagesSquareIcon,
  NotebookTextIcon,
  SendIcon,
  Table2Icon,
  type LucideIcon,
} from "lucide-react";

import type { CredentialName, ServiceProvider, ServiceReadiness } from "@/schemas/services";

/**
 * Service names, provider labels and formatting for the Phase 3d readiness UI
 * (docs/design.md "Services and readiness"). Every string is exact; change
 * only with the architect.
 */

/** Service names per `CredentialName` (design.md, Phase 3d). */
export const SERVICE_LABEL: Readonly<Record<CredentialName, string>> = {
  SMTP: "Email (SMTP)",
  Slack: "Slack",
  Discord: "Discord",
  Telegram: "Telegram",
  Google: "Google",
  Notion: "Notion",
  Airtable: "Airtable",
  GitHub: "GitHub",
  Postgres: "Postgres",
  Supabase: "Supabase",
};

/** Provider labels (design.md, Phase 3d). */
export const PROVIDER_LABEL: Readonly<Record<ServiceProvider, string>> = {
  resend: "Resend",
  sendgrid: "SendGrid",
  postmark: "Postmark",
  supabase: "Supabase",
};

/** Readiness badge and chip text (design.md, Phase 3d). */
export const READINESS_LABEL: Readonly<Record<ServiceReadiness["level"], string>> = {
  ready: "Ready",
  needs_setup: "Needs setup",
};

/**
 * One lucide icon per service, taken from `node-catalog.md` "Setup guides".
 * Google has two catalog types (Gmail and Sheets); the Gmail icon stands for
 * the service as a whole.
 */
export const SERVICE_ICON: Readonly<Record<CredentialName, LucideIcon>> = {
  SMTP: MailIcon,
  Slack: HashIcon,
  Discord: MessagesSquareIcon,
  Telegram: SendIcon,
  Google: MailIcon,
  Notion: NotebookTextIcon,
  Airtable: Table2Icon,
  GitHub: CircleDotIcon,
  Postgres: DatabaseIcon,
  Supabase: DatabaseZapIcon,
};

/** "<name>" or "<name> via <provider>" (design.md: "Email (SMTP) via Resend"). */
export function serviceName(credential: CredentialName, provider: ServiceProvider | null): string {
  return provider ? `${SERVICE_LABEL[credential]} via ${PROVIDER_LABEL[provider]}` : SERVICE_LABEL[credential];
}

/** ", " between names and " and " before the last (design.md: "Slack, Google and Notion"). */
export function joinNames(names: readonly string[]): string {
  if (names.length === 0) return "";
  const last = names[names.length - 1]!;
  if (names.length === 1) return last;
  if (names.length === 2) return `${names[0]!} and ${last}`;
  return `${names.slice(0, -1).join(", ")} and ${last}`;
}

/**
 * One-line readiness summary (design.md, Phase 3d):
 * - ready, nothing used: "No new account needed."
 * - ready, existing services: "No new account needed. Uses <names> from your app."
 * - needs setup: "New service: <names>" and/or "Extra steps: <names>", joined " · ".
 */
export function readinessLine(readiness: ServiceReadiness): string {
  if (readiness.level === "ready") {
    if (readiness.usesExisting.length === 0) return "No new account needed.";
    const names = joinNames(readiness.usesExisting.map((credential) => SERVICE_LABEL[credential]));
    return `No new account needed. Uses ${names} from your app.`;
  }

  const parts: string[] = [];
  if (readiness.newServices.length > 0) {
    parts.push(`New service: ${joinNames(readiness.newServices.map((credential) => SERVICE_LABEL[credential]))}`);
  }
  if (readiness.extraSetup.length > 0) {
    parts.push(`Extra steps: ${joinNames(readiness.extraSetup.map((credential) => SERVICE_LABEL[credential]))}`);
  }
  return parts.join(" · ");
}
