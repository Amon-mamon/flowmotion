import { z } from "zod";

import { CREDENTIAL_NAMES, type CredentialName } from "@/lib/n8n-catalog/allowlist";

/**
 * Phase 3d (D-92..D-98, docs/contract.md section 6 "Phase 3d"): detected
 * services, readiness labels and setup guides. Runtime-neutral: shared by the
 * server read paths and the frontend. Everything here is built by our code at
 * read time, never by the model.
 */

/** CredentialName: same names and order as CREDENTIAL_NAMES. */
export const credentialNameSchema = z.enum(CREDENTIAL_NAMES);
export type { CredentialName };

export const SERVICE_PROVIDERS = ["resend", "sendgrid", "postmark", "supabase"] as const;
export const serviceProviderSchema = z.enum(SERVICE_PROVIDERS);
export type ServiceProvider = z.infer<typeof serviceProviderSchema>;

const CREDENTIAL_INDEX: ReadonlyMap<string, number> = new Map(
  CREDENTIAL_NAMES.map((name, index) => [name, index]),
);

/** True when the list has no duplicates and follows CREDENTIAL_NAMES order. */
function inCredentialOrder(list: readonly CredentialName[]): boolean {
  for (let i = 1; i < list.length; i += 1) {
    const prev = CREDENTIAL_INDEX.get(list[i - 1] as string) ?? -1;
    const cur = CREDENTIAL_INDEX.get(list[i] as string) ?? -1;
    if (cur <= prev) return false;
  }
  return true;
}

const credentialListSchema = z
  .array(credentialNameSchema)
  .max(CREDENTIAL_NAMES.length)
  .refine(inCredentialOrder, { message: "Credentials must be unique and in CREDENTIAL_NAMES order" });

/** A name that matched (package name or env var NAME; never a value). */
const evidenceNameSchema = z.string().min(1).max(120);

export const detectedServiceSchema = z.object({
  credential: credentialNameSchema,
  provider: serviceProviderSchema.nullable(),
  /** The app already holds a key or settings n8n can take as they are (D-94). */
  pasteReady: z.boolean(),
  evidence: z.array(evidenceNameSchema).min(1).max(5),
});
export type DetectedService = z.infer<typeof detectedServiceSchema>;

/** 0..10 entries, one per credential, in CREDENTIAL_NAMES order. */
export const detectedServicesSchema = z
  .array(detectedServiceSchema)
  .max(CREDENTIAL_NAMES.length)
  .refine((list) => inCredentialOrder(list.map((s) => s.credential)), {
    message: "Detected services must be unique and in CREDENTIAL_NAMES order",
  });

export const READINESS_LEVELS = ["ready", "needs_setup"] as const;
export const readinessLevelSchema = z.enum(READINESS_LEVELS);
export type ReadinessLevel = z.infer<typeof readinessLevelSchema>;

export const serviceReadinessSchema = z
  .object({
    level: readinessLevelSchema,
    usesExisting: credentialListSchema,
    extraSetup: credentialListSchema,
    newServices: credentialListSchema,
  })
  .refine(
    (r) => {
      const all = [...r.usesExisting, ...r.extraSetup, ...r.newServices];
      return new Set(all).size === all.length;
    },
    { message: "Readiness lists must be disjoint" },
  )
  .refine(
    (r) =>
      r.level === (r.extraSetup.length === 0 && r.newServices.length === 0 ? "ready" : "needs_setup"),
    { message: "Readiness level does not match its lists" },
  );
export type ServiceReadiness = z.infer<typeof serviceReadinessSchema>;

/** The only hosts a setup guide may link to (contract section 11 "Phase 3d" G5). */
export const SETUP_GUIDE_LINK_HOSTS = [
  "docs.n8n.io",
  "api.slack.com",
  "support.discord.com",
  "core.telegram.org",
  "console.cloud.google.com",
  "developers.notion.com",
  "airtable.com",
  "github.com",
  "supabase.com",
  "resend.com",
  "www.twilio.com",
  "postmarkapp.com",
] as const;
const LINK_HOST_SET: ReadonlySet<string> = new Set<string>(SETUP_GUIDE_LINK_HOSTS);

/** https only, host exactly one of SETUP_GUIDE_LINK_HOSTS, no userinfo, no port. */
export function isAllowedSetupGuideUrl(value: string): boolean {
  if (!value.startsWith("https://")) return false;
  if (/[\s\u0000-\u001f\u007f\\]/.test(value)) return false;
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    return false;
  }
  if (url.protocol !== "https:") return false;
  if (url.username !== "" || url.password !== "") return false;
  if (url.port !== "") return false;
  // The raw authority must be exactly the host (catches "@" and explicit ":443").
  const authority = value.slice("https://".length).split(/[/?#]/, 1)[0] ?? "";
  if (authority !== url.hostname) return false;
  return LINK_HOST_SET.has(url.hostname);
}

/** Plain text: no control characters, no "://". */
const guideText = (min: number, max: number) =>
  z
    .string()
    .min(min)
    .max(max)
    .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), {
      message: "Control characters are not allowed",
    })
    .refine((value) => !value.includes("://"), { message: "Links are not allowed in guide text" });

export const setupGuideLinkSchema = z.object({
  label: guideText(1, 80),
  url: z.string().max(2048).refine(isAllowedSetupGuideUrl, {
    message: "Link must be https on an allowed host",
  }),
});
export type SetupGuideLink = z.infer<typeof setupGuideLinkSchema>;

export const SETUP_GUIDE_STEP_ID_PATTERN = /^[A-Za-z0-9:_-]{1,80}$/;
export const SETUP_GUIDE_SECTION_ID_PATTERN = /^[A-Za-z0-9:_-]{1,60}$/;

export const setupGuideStepSchema = z.object({
  id: z.string().regex(SETUP_GUIDE_STEP_ID_PATTERN),
  text: guideText(1, 600),
  /** A YOUR_ token or a fixed value from our guide text, never a secret. */
  copy: guideText(1, 200).nullable(),
});
export type SetupGuideStep = z.infer<typeof setupGuideStepSchema>;

export const SETUP_GUIDE_SECTION_KINDS = [
  "import",
  "credential",
  "own_api",
  "placeholders",
  "webhook",
  "schedule",
  "activate",
] as const;
export const setupGuideSectionKindSchema = z.enum(SETUP_GUIDE_SECTION_KINDS);
export type SetupGuideSectionKind = z.infer<typeof setupGuideSectionKindSchema>;

export const SETUP_GUIDE_SECTION_STATUSES = ["existing", "extra_setup", "new_service"] as const;
export const setupGuideSectionStatusSchema = z.enum(SETUP_GUIDE_SECTION_STATUSES);
export type SetupGuideSectionStatus = z.infer<typeof setupGuideSectionStatusSchema>;

export const setupGuideSectionSchema = z.object({
  id: z.string().regex(SETUP_GUIDE_SECTION_ID_PATTERN),
  kind: setupGuideSectionKindSchema,
  title: guideText(1, 80),
  /** Credential sections only. */
  service: credentialNameSchema.nullable(),
  /** Credential sections only, e.g. "slackApi". */
  n8nCredentialType: z.string().regex(/^[A-Za-z0-9]{1,60}$/).nullable(),
  /** Credential sections only. */
  status: setupGuideSectionStatusSchema.nullable(),
  provider: serviceProviderSchema.nullable(),
  intro: guideText(1, 600),
  /** Node labels. */
  usedBy: z.array(guideText(1, 60)).max(40),
  /** DetectedService.evidence of that credential. */
  evidence: z.array(evidenceNameSchema).max(5),
  steps: z.array(setupGuideStepSchema).min(1).max(60),
  links: z.array(setupGuideLinkSchema).max(4),
});
export type SetupGuideSection = z.infer<typeof setupGuideSectionSchema>;

export const setupGuideSchema = z
  .object({
    version: z.string().min(1).max(20),
    stepCount: z.number().int().min(1).max(300),
    sections: z.array(setupGuideSectionSchema).min(2).max(20),
  })
  .refine(
    (guide) => {
      const ids = guide.sections.flatMap((s) => s.steps.map((step) => step.id));
      return new Set(ids).size === ids.length;
    },
    { message: "Step ids must be unique" },
  )
  .refine(
    (guide) => guide.stepCount === guide.sections.reduce((sum, s) => sum + s.steps.length, 0),
    { message: "stepCount must equal the number of steps" },
  );
export type SetupGuide = z.infer<typeof setupGuideSchema>;
