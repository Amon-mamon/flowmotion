import { fireEvent, screen } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  usePathname: () => "/dashboard",
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { profile } from "@/features/profile/fixtures";
import { AppShell, SIDEBAR_STORAGE_KEY } from "@/features/shell/app-shell";
import { SIDEBAR_COPY } from "@/features/shell/sidebar";
import { mockFetch, ok, renderWithQuery } from "@/features/test-utils/render";

function renderShell() {
  mockFetch([{ match: (u) => u === "/api/profile", respond: () => ok(profile) }]);
  renderWithQuery(
    <AppShell>
      <p>content</p>
    </AppShell>,
  );
  return screen.getByRole("complementary", { name: "Sidebar" });
}

afterEach(() => {
  vi.unstubAllGlobals();
  // Reset to expanded for the next test (module state and storage).
  const collapse = screen.queryByRole("button", { name: SIDEBAR_COPY.expand });
  if (collapse) fireEvent.click(collapse);
  window.localStorage.removeItem(SIDEBAR_STORAGE_KEY);
});

describe("AppShell sidebar collapse (owner request 2026-12-01)", () => {
  it("collapses and expands with the toggle and remembers the choice", () => {
    const aside = renderShell();
    expect(aside).toHaveAttribute("data-collapsed", "false");
    fireEvent.click(screen.getByRole("button", { name: SIDEBAR_COPY.collapse }));
    expect(aside).toHaveAttribute("data-collapsed", "true");
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe("1");
    fireEvent.click(screen.getByRole("button", { name: SIDEBAR_COPY.expand }));
    expect(aside).toHaveAttribute("data-collapsed", "false");
    expect(window.localStorage.getItem(SIDEBAR_STORAGE_KEY)).toBe("0");
  });

  it("Cmd+B toggles, but not while typing in a field", () => {
    const aside = renderShell();
    fireEvent.keyDown(window, { key: "b", metaKey: true });
    expect(aside).toHaveAttribute("data-collapsed", "true");

    const input = document.createElement("input");
    document.body.appendChild(input);
    fireEvent.keyDown(input, { key: "b", ctrlKey: true });
    expect(aside).toHaveAttribute("data-collapsed", "true");
    input.remove();

    fireEvent.keyDown(window, { key: "b", ctrlKey: true });
    expect(aside).toHaveAttribute("data-collapsed", "false");
  });
});
