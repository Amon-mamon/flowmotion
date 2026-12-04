import { afterEach, describe, expect, it, vi } from "vitest";

import { platformStorageKey, readLastPlatform, saveLastPlatform } from "@/features/platforms/platform-storage";

const projectId = "0b6a2c1e-1111-4a1a-9c1a-000000000001";

// happy-dom's localStorage does not route through Storage.prototype: spy on the
// instance and restore by hand after each test.
const storageSpies: Array<{ mockRestore: () => void }> = [];
function spyStorage(method: "getItem" | "setItem", impl: (...args: string[]) => string | null | void) {
  const spy = vi.spyOn(window.localStorage, method).mockImplementation(impl as never);
  storageSpies.push(spy);
  return spy;
}

afterEach(() => {
  storageSpies.splice(0).forEach((spy) => spy.mockRestore());
  vi.restoreAllMocks();
  window.localStorage.clear();
});

describe("platform storage (Phase 5a, D-118)", () => {
  it("key is fm:platform:<projectId>", () => {
    expect(platformStorageKey(projectId)).toBe(`fm:platform:${projectId}`);
  });

  it("nothing stored reads n8n", () => {
    expect(readLastPlatform(projectId)).toBe("n8n");
  });

  it("stored n8n reads n8n; save writes the id", () => {
    saveLastPlatform(projectId, "n8n");
    expect(window.localStorage.getItem(`fm:platform:${projectId}`)).toBe("n8n");
    expect(readLastPlatform(projectId)).toBe("n8n");
  });

  it.each(["make", "zapier", "activepieces", "garbage", "", '{"x":1}'])(
    "stored %j (not a live platform) reads n8n",
    (value) => {
      window.localStorage.setItem(`fm:platform:${projectId}`, value);
      expect(readLastPlatform(projectId)).toBe("n8n");
    },
  );

  it("is per project", () => {
    window.localStorage.setItem("fm:platform:other", "garbage");
    saveLastPlatform(projectId, "n8n");
    expect(window.localStorage.getItem("fm:platform:other")).toBe("garbage");
  });

  it("throwing getItem reads n8n; throwing setItem does not throw", () => {
    const getItem = spyStorage("getItem", () => {
      throw new Error("blocked");
    });
    const setItem = spyStorage("setItem", () => {
      throw new Error("blocked");
    });
    expect(readLastPlatform(projectId)).toBe("n8n");
    expect(() => saveLastPlatform(projectId, "n8n")).not.toThrow();
    expect(getItem).toHaveBeenCalled();
    expect(setItem).toHaveBeenCalled();
  });

  it("a throwing localStorage getter reads n8n and saves nothing", () => {
    const getter = vi.spyOn(window, "localStorage", "get").mockImplementation(() => {
      throw new Error("SecurityError");
    });
    expect(readLastPlatform(projectId)).toBe("n8n");
    expect(() => saveLastPlatform(projectId, "n8n")).not.toThrow();
    expect(getter).toHaveBeenCalledTimes(2);
    getter.mockRestore();
  });
});
