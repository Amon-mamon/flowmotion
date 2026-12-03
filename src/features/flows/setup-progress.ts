"use client";

import { useCallback, useMemo, useSyncExternalStore } from "react";

import { SETUP_GUIDE_STEP_ID_PATTERN, type SetupGuide } from "@/schemas/services";

/**
 * Setup guide progress (docs/contract.md section 11 "Phase 3d" G5, D-97):
 * browser-only, keyed by the flow and the guide version. The value is a JSON
 * array of done step ids; nothing is ever sent to the server. Unknown ids,
 * non-arrays, and oversized values are ignored, and blocked storage still lets
 * the user tick steps for the current page (in-memory copy).
 */

export const SETUP_PROGRESS_KEY_PREFIX = "fm:setup-guide";
const MAX_STORED_IDS = 300;

/** exact (contract G5): "fm:setup-guide:<flowId>:v<version>". */
export function setupProgressKey(flowId: string, version: string): string {
  return `${SETUP_PROGRESS_KEY_PREFIX}:${flowId}:v${version}`;
}

/** In-page copy so ticking still works when storage throws (private mode). */
const memory = new Map<string, string[]>();
const listeners = new Map<string, Set<() => void>>();

function notify(key: string): void {
  listeners.get(key)?.forEach((listener) => listener());
}

function parseStored(raw: string): string[] | null {
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!Array.isArray(value)) return null;
  const ids: string[] = [];
  for (const entry of value) {
    if (typeof entry !== "string") continue;
    if (!SETUP_GUIDE_STEP_ID_PATTERN.test(entry)) continue;
    if (ids.includes(entry)) continue;
    ids.push(entry);
    if (ids.length === MAX_STORED_IDS) break;
  }
  return ids;
}

/** Done step ids, filtered to the guide's own steps (unknown ids are ignored). */
export function readSetupProgress(key: string, knownIds: readonly string[]): string[] {
  const known = new Set(knownIds);
  let ids: string[] = [];
  // R3d-3: the in-page copy wins when present. If setItem failed but getItem
  // still returns the old stored value, reading storage first would undo a tick.
  const inMemory = memory.get(key);
  if (inMemory !== undefined) {
    ids = inMemory;
  } else {
    try {
      const raw = window.localStorage.getItem(key);
      ids = raw === null ? [] : (parseStored(raw) ?? []);
    } catch {
      ids = [];
    }
  }
  return ids.filter((id) => known.has(id));
}

export function writeSetupProgress(key: string, ids: readonly string[]): void {
  const unique = [...new Set(ids)].slice(0, MAX_STORED_IDS);
  memory.set(key, unique);
  try {
    window.localStorage.setItem(key, JSON.stringify(unique));
  } catch {
    // Storage blocked: the progress lasts for this page only.
  }
  notify(key);
}

export function resetSetupProgress(key: string): void {
  memory.delete(key);
  try {
    window.localStorage.removeItem(key);
  } catch {
    // Storage blocked: nothing was written.
  }
  notify(key);
}

export function subscribeSetupProgress(key: string, listener: () => void): () => void {
  const set = listeners.get(key) ?? new Set<() => void>();
  set.add(listener);
  listeners.set(key, set);
  return () => {
    set.delete(listener);
    if (set.size === 0) listeners.delete(key);
  };
}

export type SetupProgress = {
  /** Step ids of the guide; unknown stored ids never reach the UI. */
  knownIds: readonly string[];
  doneIds: readonly string[];
  doneCount: number;
  total: number;
  isDone: (id: string) => boolean;
  toggle: (id: string) => void;
  reset: () => void;
};

/**
 * Progress for one flow's setup guide. Every mounted guide on the page shares
 * the same storage key, so ticking a step in the review dialog updates the tab
 * (and the reverse). The server render and first paint show no progress; the
 * saved value applies right after hydration.
 */
export function useSetupProgress(flowId: string, guide: SetupGuide | null): SetupProgress {
  const knownIds = useMemo(
    () =>
      guide === null ? [] : guide.sections.flatMap((section) => section.steps.map((step) => step.id)),
    [guide],
  );
  const total = guide?.stepCount ?? 0;
  const key = guide === null ? null : setupProgressKey(flowId, guide.version);

  const snapshot = useSyncExternalStore(
    (listener) => (key === null ? () => {} : subscribeSetupProgress(key, listener)),
    () => (key === null ? "" : readSetupProgress(key, knownIds).join("\n")),
    () => "",
  );
  const doneIds = snapshot === "" ? [] : snapshot.split("\n");

  const toggle = useCallback(
    (id: string) => {
      if (key === null || !knownIds.includes(id)) return;
      const current = readSetupProgress(key, knownIds);
      const next = current.includes(id) ? current.filter((done) => done !== id) : [...current, id];
      writeSetupProgress(key, next);
    },
    [key, knownIds],
  );

  const reset = useCallback(() => {
    if (key === null) return;
    resetSetupProgress(key);
  }, [key]);

  return {
    knownIds,
    doneIds,
    doneCount: doneIds.length,
    total,
    isDone: (id) => doneIds.includes(id),
    toggle,
    reset,
  };
}
