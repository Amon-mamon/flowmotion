import { CREDENTIAL_NAMES, type CredentialName } from "@/lib/n8n-catalog/allowlist";
import type { ServiceProvider } from "@/schemas/services";

/**
 * `<detected_services>` prompt block (docs/contract.md section 11 "Phase 3d"
 * G4, D-95). It holds only fixed words from our tables (credential names and
 * provider labels, or `none`), never an evidence label or other repo text.
 * Pure and runtime-neutral.
 */

export const PROVIDER_LABELS: Readonly<Record<ServiceProvider, string>> = {
  resend: "Resend",
  sendgrid: "SendGrid",
  postmark: "Postmark",
  supabase: "Supabase",
};

export interface PromptService {
  credential: CredentialName;
  provider: ServiceProvider | null;
}

export function detectedServicesBlock(services: readonly PromptService[]): string {
  const items: string[] = [];
  for (const credential of CREDENTIAL_NAMES) {
    const service = services.find((entry) => entry.credential === credential);
    if (service === undefined) continue;
    items.push(service.provider === null ? credential : `${credential} (via ${PROVIDER_LABELS[service.provider]})`);
  }
  return `<detected_services>\n${items.length === 0 ? "none" : items.join(", ")}\n</detected_services>\n`;
}

/** The longest possible block: every credential, the longest provider label where one can apply (SMTP, Postgres). */
export const DETECTED_SERVICES_BLOCK_MAX_CHARS = detectedServicesBlock(
  CREDENTIAL_NAMES.map((credential) => ({
    credential,
    provider: credential === "SMTP" ? "sendgrid" : credential === "Postgres" ? "supabase" : null,
  })),
).length;
