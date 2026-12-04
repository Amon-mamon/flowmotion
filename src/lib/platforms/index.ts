import { isLivePlatform, platformIdSchema, type LivePlatformId } from "@/schemas/platform";

import { n8nPlatform } from "./n8n";
import type { AutomationPlatform } from "./types";

/**
 * Phase 5a platform registry (D-120; docs/contract.md section 11 "Phase 5a"
 * P2). Only live platforms have an entry; coming-soon platforms have no
 * module at all (D-119). Jobs, server code, and routes reach the n8n
 * compiler, validator, export check, explanation, setup guide, node
 * reference, and versions only through here (source test).
 */

export const PLATFORMS: Readonly<Record<LivePlatformId, AutomationPlatform>> = { n8n: n8nPlatform };

export function getPlatform(id: LivePlatformId): AutomationPlatform {
  return PLATFORMS[id];
}

/** A stored or requested value → its live platform; unknown or not live → null (fail closed). */
export function resolvePlatform(value: unknown): AutomationPlatform | null {
  const parsed = platformIdSchema.safeParse(value);
  if (!parsed.success || !isLivePlatform(parsed.data)) return null;
  return PLATFORMS[parsed.data];
}

export { capabilitiesOf, capabilityLimitLines, credentialsOf } from "./capabilities";
export type { AutomationPlatform, PlatformCapabilities, PlatformExport, TriggerKind } from "./types";
