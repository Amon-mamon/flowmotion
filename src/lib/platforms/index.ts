/**
 * Phase 5a platforms (D-120; docs/contract.md section 11 "Phase 5a" P2, P5).
 * The registry lives in registry.ts; compatibility (P5) in compatibility.ts.
 */
export { PLATFORMS, getPlatform, resolvePlatform } from "./registry";
export { capabilitiesOf, capabilityLimitLines, credentialsOf } from "./capabilities";
export {
  COMING_SOON_REASON,
  platformSupportList,
  platformSupportOf,
  type PlatformSupportResult,
  type RecommendationShape,
} from "./compatibility";
export type { AutomationPlatform, PlatformCapabilities, PlatformExport, TriggerKind } from "./types";
