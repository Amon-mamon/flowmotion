import { z } from "zod";

/**
 * Phase 5a (D-117..D-124, docs/contract.md section 6 "Phase 5a" and section 11
 * "Phase 5a" P1): automation platform ids. Pure data, no imports from
 * src/lib/**, so the client may import it.
 */

/** Every known platform, in picker order (OQ-48). */
export const PLATFORM_IDS = ["n8n", "make", "activepieces", "zapier"] as const;
export const platformIdSchema = z.enum(PLATFORM_IDS);
export type PlatformId = z.infer<typeof platformIdSchema>;

/** Platforms that can be analyzed and generated for now (D-119). */
export const LIVE_PLATFORM_IDS = ["n8n"] as const;
export type LivePlatformId = (typeof LIVE_PLATFORM_IDS)[number];
export const livePlatformIdSchema = z.enum(LIVE_PLATFORM_IDS);

const LIVE_SET: ReadonlySet<string> = new Set<string>(LIVE_PLATFORM_IDS);

export function isLivePlatform(id: PlatformId): id is LivePlatformId {
  return LIVE_SET.has(id);
}

export const PLATFORM_LABELS: Readonly<Record<PlatformId, string>> = {
  n8n: "n8n",
  make: "Make",
  activepieces: "Activepieces",
  zapier: "Zapier",
};

/**
 * Phase 5a re-scope (D-128; section 6, section 11 "Phase 5a" P5): whether one
 * platform can build a recommendation. `reason` is null exactly when
 * supported; otherwise 1..80 chars of plain text built by our code, never
 * model or repo text.
 */
export const platformSupportSchema = z
  .object({
    platform: platformIdSchema,
    supported: z.boolean(),
    reason: z.string().min(1).max(80).nullable(),
  })
  .strict()
  .refine((entry) => entry.supported === (entry.reason === null), {
    message: "reason must be null exactly when supported",
  });
export type PlatformSupport = z.infer<typeof platformSupportSchema>;

/** Exactly one entry per PLATFORM_IDS id, in that order. */
export const platformSupportListSchema = z
  .array(platformSupportSchema)
  .length(PLATFORM_IDS.length)
  .refine((list) => list.every((entry, index) => entry.platform === PLATFORM_IDS[index]), {
    message: "one entry per platform, in PLATFORM_IDS order",
  });
export type PlatformSupportList = z.infer<typeof platformSupportListSchema>;

/** POST /api/projects/:id/analyze body (Phase 5a, D-119). */
export const analyzeBodySchema = z.object({ platform: platformIdSchema }).strict();
export type AnalyzeBody = z.infer<typeof analyzeBodySchema>;
