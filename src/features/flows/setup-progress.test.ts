import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { scheduleSetupGuide } from "@/features/flows/fixtures";
import {
  SETUP_PROGRESS_KEY_PREFIX,
  readSetupProgress,
  resetSetupProgress,
  setupProgressKey,
  useSetupProgress,
  writeSetupProgress,
} from "@/features/flows/setup-progress";
import type { SetupGuide } from "@/schemas/services";

const key = setupProgressKey("7d1e2f3a-6666-4f6f-8a6f-000000000007", "1");
const ids = scheduleSetupGuide.sections.flatMap((section) => section.steps.map((step) => step.id));

afterEach(() => {
  vi.restoreAllMocks();
  window.localStorage.clear();
  // The in-page copy survives localStorage.clear(), so drop it per key.
  resetSetupProgress(key);
  resetSetupProgress(setupProgressKey("flow-b", "1"));
  resetSetupProgress(setupProgressKey("flow-c", "1"));
  resetSetupProgress(setupProgressKey("flow-d", "1"));
});

describe("setup progress storage (contract G5, D-97)", () => {
  it("uses the exact key: fm:setup-guide:<flowId>:v<version>", () => {
    expect(SETUP_PROGRESS_KEY_PREFIX).toBe("fm:setup-guide");
    expect(setupProgressKey("abc", "1")).toBe("fm:setup-guide:abc:v1");
    expect(key).toBe("fm:setup-guide:7d1e2f3a-6666-4f6f-8a6f-000000000007:v1");
  });

  it("writes a JSON array of step ids and reads it back in guide order", () => {
    writeSetupProgress(key, [ids[2]!, ids[0]!]);
    expect(window.localStorage.getItem(key)).toBe(JSON.stringify([ids[2], ids[0]]));
    expect(readSetupProgress(key, ids)).toEqual([ids[2], ids[0]]);
  });

  it("drops unknown ids, duplicates, and anything that is not an array", () => {
    window.localStorage.setItem(key, JSON.stringify([ids[0], "unknown:id", ids[0], 7, null]));
    expect(readSetupProgress(key, ids)).toEqual([ids[0]]);

    window.localStorage.setItem(key, JSON.stringify({ done: ids }));
    expect(readSetupProgress(key, ids)).toEqual([]);

    window.localStorage.setItem(key, "not json");
    expect(readSetupProgress(key, ids)).toEqual([]);
  });

  it("ignores a stored value with 10,000 entries safely", () => {
    const huge = Array.from({ length: 10_000 }, (_, index) => (index === 0 ? ids[0]! : `unknown:${index}`));
    window.localStorage.setItem(key, JSON.stringify(huge));
    expect(readSetupProgress(key, ids)).toEqual([ids[0]]);
  });

  it("resets to no progress", () => {
    writeSetupProgress(key, [ids[0]!]);
    resetSetupProgress(key);
    expect(window.localStorage.getItem(key)).toBeNull();
    expect(readSetupProgress(key, ids)).toEqual([]);
  });

  it("keeps progress for the page when storage throws (private mode)", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    writeSetupProgress(key, [ids[1]!]);
    expect(readSetupProgress(key, ids)).toEqual([ids[1]]);
    resetSetupProgress(key);
    expect(readSetupProgress(key, ids)).toEqual([]);
  });

  it("a tick survives when only setItem throws and getItem still returns the old value (R3d-3)", () => {
    writeSetupProgress(key, [ids[0]!]);
    // happy-dom's localStorage does not route through Storage.prototype, so spy on
    // the instance and restore it here (restoreAllMocks does not undo it reliably).
    const setItem = vi.spyOn(window.localStorage, "setItem").mockImplementation(() => {
      throw new Error("quota exceeded");
    });
    try {
      writeSetupProgress(key, [ids[0]!, ids[1]!]);
      // Storage still holds the old value, but the in-page copy wins.
      expect(window.localStorage.getItem(key)).toBe(JSON.stringify([ids[0]]));
      expect(readSetupProgress(key, ids)).toEqual([ids[0], ids[1]]);
    } finally {
      setItem.mockRestore();
    }
  });

  it("the hook ticks steps, persists the exact key and value, and reloads them", () => {
    const { result, unmount } = renderHook(() => useSetupProgress("flow-b", scheduleSetupGuide));
    expect(result.current.doneCount).toBe(0);
    expect(result.current.total).toBe(5);

    act(() => result.current.toggle(ids[0]!));
    expect(result.current.doneCount).toBe(1);
    expect(window.localStorage.getItem(setupProgressKey("flow-b", "1"))).toBe(JSON.stringify([ids[0]]));

    // Ticking the same step again unticks it.
    act(() => result.current.toggle(ids[0]!));
    expect(result.current.doneCount).toBe(0);

    act(() => result.current.toggle(ids[0]!));
    unmount();

    // Reload: a fresh mount reads the saved value.
    const second = renderHook(() => useSetupProgress("flow-b", scheduleSetupGuide));
    expect(second.result.current.doneCount).toBe(1);
    expect(second.result.current.isDone(ids[0]!)).toBe(true);

    act(() => second.result.current.reset());
    expect(second.result.current.doneCount).toBe(0);
    expect(window.localStorage.getItem(setupProgressKey("flow-b", "1"))).toBeNull();
  });

  it("the hook ignores ids that are not in the guide and a null guide", () => {
    const { result } = renderHook(() => useSetupProgress("flow-c", scheduleSetupGuide));
    act(() => result.current.toggle("unknown:id"));
    expect(result.current.doneCount).toBe(0);

    const none = renderHook(() => useSetupProgress("flow-d", null));
    expect(none.result.current.total).toBe(0);
    expect(none.result.current.knownIds).toEqual([]);
    act(() => none.result.current.toggle(ids[0]!));
    expect(none.result.current.doneCount).toBe(0);
  });

  it("the hook still ticks steps when storage throws (private mode)", () => {
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
      throw new Error("blocked");
    });
    const { result } = renderHook(() => useSetupProgress("flow-c", scheduleSetupGuide));
    act(() => result.current.toggle(ids[0]!));
    expect(result.current.doneCount).toBe(1);
    expect(result.current.isDone(ids[0]!)).toBe(true);
    act(() => result.current.reset());
    expect(result.current.doneCount).toBe(0);
  });

  it("a stored value written before the guide loaded still counts after the guide arrives", () => {
    writeSetupProgress(setupProgressKey("flow-d", "1"), [ids[0]!]);
    const guide: SetupGuide = scheduleSetupGuide;
    const { result } = renderHook(() => useSetupProgress("flow-d", guide));
    expect(result.current.isDone(ids[0]!)).toBe(true);
  });
});
