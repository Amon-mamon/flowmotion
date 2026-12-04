import { isLivePlatform, platformIdSchema, type LivePlatformId } from "@/schemas/platform";

/**
 * Last platform chosen per project (D-118), only to preselect the Generate
 * pop-up; written after a generate 202 (D-126).
 * Every storage access is wrapped: blocked storage means "n8n" and nothing saved.
 */
const DEFAULT_PLATFORM: LivePlatformId = "n8n";

export function platformStorageKey(projectId: string): string {
  return `fm:platform:${projectId}`;
}

export function readLastPlatform(projectId: string): LivePlatformId {
  try {
    const raw = window.localStorage.getItem(platformStorageKey(projectId));
    const parsed = platformIdSchema.safeParse(raw);
    return parsed.success && isLivePlatform(parsed.data) ? parsed.data : DEFAULT_PLATFORM;
  } catch {
    return DEFAULT_PLATFORM;
  }
}

export function saveLastPlatform(projectId: string, id: LivePlatformId): void {
  try {
    window.localStorage.setItem(platformStorageKey(projectId), id);
  } catch {
    // Storage blocked: nothing is remembered and nothing is shown.
  }
}
