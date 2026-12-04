import { z } from "zod";

import { isAllowedNodeType, type AllowedNodeType } from "@/lib/n8n-catalog/allowlist";
import { containsSchemeSeparator } from "@/lib/flowspec/expression";
import { uuidSchema } from "@/schemas/api";
import { flowStatusSchema } from "@/schemas/flow-status";
import {
  LIVE_PLATFORM_IDS,
  PLATFORM_IDS,
  livePlatformIdSchema,
  platformSupportListSchema,
  type PlatformId,
} from "@/schemas/platform";
import { credentialNameSchema, serviceReadinessSchema } from "@/schemas/services";

/**
 * Recommendation schemas (docs/contract.md sections 6 and 7). Runtime-neutral.
 */

export const triggerKindSchema = z.enum(["webhook", "schedule", "manual"]);
export type TriggerKind = z.infer<typeof triggerKindSchema>;

export const riskLevelSchema = z.enum(["low", "medium", "high"]);
export type RiskLevel = z.infer<typeof riskLevelSchema>;

export const recommendationStatusSchema = z.enum(["new", "selected", "generated"]);
export type RecommendationStatus = z.infer<typeof recommendationStatusSchema>;

export const allowedNodeTypeSchema = z.custom<AllowedNodeType>(
  (value) => typeof value === "string" && isAllowedNodeType(value),
  { message: "Unknown node type" },
);

/** Re-exported from src/schemas/services.ts (Phase 3d, D-92). */
export { credentialNameSchema };

/** Free text from the model: plain text only, no control characters. */
const plainText = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/.test(value), {
      message: "Control characters are not allowed",
    });

// --- Phase 3c (D-72..D-74) -----------------------------------------------------

/** The 9 automation categories in display order (labels and descriptions in docs/design.md). */
export const AUTOMATION_CATEGORIES = [
  "reminders",
  "notifications",
  "reports",
  "customer_emails",
  "data_sync",
  "monitoring",
  "approvals",
  "integrations",
  "other",
] as const;
export const automationCategorySchema = z.enum(AUTOMATION_CATEGORIES);
export type AutomationCategory = z.infer<typeof automationCategorySchema>;

export const AUTOMATION_SIZES = ["quick", "standard", "advanced"] as const;
export const automationSizeSchema = z.enum(AUTOMATION_SIZES);
export type AutomationSize = z.infer<typeof automationSizeSchema>;

/** A host-like token with a fixed TLD list; also catches e-mail addresses (D-79). */
const HOW_IT_WORKS_HOST =
  /(?<![A-Za-z0-9-])[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:com|net|org|io|dev|app|ai|co|xyz|info|biz|site|online|tech|cloud|link|uk|de|eu)(?![A-Za-z0-9-])/i;

/** Invisible and bidi characters (D-79). */
const HOW_IT_WORKS_INVISIBLE = /[\u00AD\u061C\u180E\u200B-\u200F\u2028-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/;

/**
 * No link, host or invisible / bidi character in a "How it works" string
 * (D-79, contract section 11 "Phase 3c review fixes" B3). Accepted limit: an
 * obfuscated host written in words passes; it is plain, non-clickable text.
 */
export function isLinkFreeText(value: string): boolean {
  if (value.includes("://") || containsSchemeSeparator(value)) return false;
  if (value.toLowerCase().includes("www.")) return false;
  if (HOW_IT_WORKS_HOST.test(value)) return false;
  return !HOW_IT_WORKS_INVISIBLE.test(value);
}

/**
 * One "How it works" string: trimmed plain text, no control characters (so no
 * line breaks or tabs), no leading "=" (n8n expression marker), no "{{", and
 * no link, host or invisible character (D-79).
 */
const howItWorksText = (min: number, max: number) =>
  z
    .string()
    // Before trim: trim would remove a leading or trailing U+FEFF / U+2028.
    .refine(isLinkFreeText, { message: "Links, hosts and invisible characters are not allowed" })
    .trim()
    .min(min)
    .max(max)
    .refine((value) => !/[\u0000-\u001f\u007f]/.test(value), {
      message: "Control characters are not allowed",
    })
    .refine((value) => !value.startsWith("="), { message: "Text must not start with =" })
    .refine((value) => !value.includes("{{"), { message: "Text must not contain {{" });

/** HowItWorks (section 6): shared by the draft parser and the Recommendation DTO. Strict. */
export const howItWorksSchema = z.strictObject({
  trigger: howItWorksText(10, 160),
  steps: z.array(howItWorksText(5, 160)).min(3).max(8),
  requirements: z.array(howItWorksText(3, 100)).max(6),
  benefit: howItWorksText(10, 240),
});
export type HowItWorks = z.infer<typeof howItWorksSchema>;

/** At most 8 recommendations kept per analysis (Phase 2d, D-36 (a); was 20). */
export const MAX_DRAFTS = 8;

/**
 * RecommendationDraft: one item of the analysis model output (section 7).
 * `parseDrafts` (src/lib/analysis/prompt.ts) filters `source_files` and
 * `required_credentials` before this schema runs and drops drafts that fail.
 */
export const recommendationDraftSchema = z.object({
  title: plainText(3, 80),
  description: plainText(10, 600),
  trigger_kind: triggerKindSchema,
  confidence: z.number().min(0).max(1),
  source_files: z.array(z.string().min(1).max(1024)).max(50),
  required_credentials: z.array(credentialNameSchema).max(10),
  risk_level: riskLevelSchema,
  node_types: z.array(allowedNodeTypeSchema).min(1).max(40),
  rationale: plainText(10, 400),
  // Phase 3c (D-74): optional and lenient, never a reason to drop the draft.
  // Missing or invalid category → "other"; size_estimate → null; how_it_works → null.
  // The secret scan of how_it_works is applied by parseDrafts (contract section 7).
  category: automationCategorySchema.catch("other"),
  size_estimate: automationSizeSchema.nullable().catch(null),
  how_it_works: howItWorksSchema.nullable().catch(null),
});
export type RecommendationDraft = z.infer<typeof recommendationDraftSchema>;

/**
 * Phase 5a (D-133, contract section 11 "Phase 5a" B6b): the newest flow of a
 * recommendation for one live platform.
 */
export const recommendationFlowSchema = z
  .object({
    platform: livePlatformIdSchema,
    flowId: uuidSchema,
    status: flowStatusSchema,
  })
  .strict();
export type RecommendationFlow = z.infer<typeof recommendationFlowSchema>;

/** True when every entry's platform comes strictly after the previous one in PLATFORM_IDS (so no duplicates). */
export function isInPlatformOrder(list: readonly { platform: PlatformId }[]): boolean {
  const positions = list.map((entry) => PLATFORM_IDS.indexOf(entry.platform));
  return positions.every((position, index) => index === 0 || position > (positions[index - 1] ?? -1));
}

/** At most one entry per live platform, in PLATFORM_IDS order. */
export const recommendationFlowListSchema = z
  .array(recommendationFlowSchema)
  .max(LIVE_PLATFORM_IDS.length)
  .refine(isInPlatformOrder, { message: "at most one entry per platform, in PLATFORM_IDS order" });
export type RecommendationFlowList = z.infer<typeof recommendationFlowListSchema>;

/** Recommendation DTO (section 6). */
export const recommendationSchema = z.object({
  id: uuidSchema,
  analysisId: uuidSchema,
  title: z.string(),
  description: z.string(),
  triggerKind: triggerKindSchema,
  confidence: z.number().min(0).max(1),
  sourceFiles: z.array(z.string()),
  requiredCredentials: z.array(z.string()),
  riskLevel: riskLevelSchema,
  nodeTypes: z.array(z.string()),
  rationale: z.string(),
  estimatedTokens: z.number().int().nonnegative(),
  /**
   * @deprecated D-133: derived from the newest flow of any platform (D-41).
   * Read `flows` instead; removed in a later phase.
   */
  status: recommendationStatusSchema,
  /**
   * @deprecated D-133: the newest flow of any platform; null when there is
   * none. Read `flows` instead; removed in a later phase.
   */
  flowId: uuidSchema.nullable(),
  /** Phase 3c: null column → "other". */
  category: automationCategorySchema,
  /** Phase 3c: model estimate; null for older rows or an invalid value. */
  sizeEstimate: automationSizeSchema.nullable(),
  /** Phase 3c: null for older rows or when the draft's value was dropped. */
  howItWorks: howItWorksSchema.nullable(),
  /** Phase 3d (D-94): computed by code at read time; always present, also on older rows. */
  readiness: serviceReadinessSchema,
  /** Phase 5a (D-128): computed by code at read time from trigger_kind and node_types; never stored. */
  platformSupport: platformSupportListSchema,
  /** Phase 5a (D-133): newest flow per live platform; [] when the recommendation has no flow. */
  flows: recommendationFlowListSchema,
});
export type Recommendation = z.infer<typeof recommendationSchema>;

/** GET /api/projects/:id/recommendations */
export const recommendationsResponseSchema = z.object({
  analysisId: uuidSchema.nullable(),
  recommendations: z.array(recommendationSchema),
});
export type RecommendationsResponse = z.infer<typeof recommendationsResponseSchema>;
