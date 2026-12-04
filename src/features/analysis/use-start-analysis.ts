"use client";

import { useRouter } from "next/navigation";

import { useAnalyze } from "@/features/analysis/queries";
import { saveLastPlatform } from "@/features/platforms/platform-storage";
import type { LivePlatformId } from "@/schemas/platform";

/**
 * Starts an analysis for the chosen platform. On HTTP 202 it remembers the
 * choice for this project (Phase 5a, D-118) and navigates to the analysis page.
 */
export function useStartAnalysis(projectId: string, options: { onStarted?: () => void } = {}) {
  const router = useRouter();
  const analyze = useAnalyze(projectId);
  const { onStarted } = options;
  return {
    start: (platform: LivePlatformId) =>
      analyze.mutate(platform, {
        onSuccess: ({ analysisId }) => {
          saveLastPlatform(projectId, platform);
          onStarted?.();
          router.push(
            `/projects/${encodeURIComponent(projectId)}/analysis/${encodeURIComponent(analysisId)}`,
          );
        },
      }),
    isPending: analyze.isPending,
    error: analyze.error,
    reset: analyze.reset,
  };
}
