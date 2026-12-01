import { fireEvent, screen, within } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

let pathname = "/integrations";
vi.mock("next/navigation", () => ({
  usePathname: () => pathname,
  useRouter: () => ({ push: vi.fn(), refresh: vi.fn() }),
}));

import { profile } from "@/features/profile/fixtures";
import { SIDEBAR_COPY, SidebarContent } from "@/features/shell/sidebar";
import { mockFetch, ok, renderWithQuery } from "@/features/test-utils/render";

afterEach(() => {
  vi.unstubAllGlobals();
  pathname = "/integrations";
  Object.defineProperty(window.navigator, "platform", { value: "", configurable: true });
});

function renderSidebar() {
  mockFetch([{ match: (u) => u === "/api/profile", respond: () => ok(profile) }]);
  renderWithQuery(<SidebarContent />);
  return screen.getByRole("navigation", { name: "Main" });
}

describe("Sidebar (Phase 2e-ui item 2)", () => {
  it("lists Dashboard, Flows, Integrations, Settings in that order", () => {
    const nav = renderSidebar();
    const names = within(nav)
      .getAllByRole("link")
      .map((link) => link.textContent);
    expect(names).toEqual(["Dashboard", "Flows", "Integrations", "Settings"]);
  });

  it("Integrations links to /integrations and is active on that path", () => {
    const nav = renderSidebar();
    const link = within(nav).getByRole("link", { name: "Integrations" });
    expect(link).toHaveAttribute("href", "/integrations");
    expect(link).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
  });

  it("is active below /integrations and not on a lookalike path", () => {
    pathname = "/integrations/ai";
    const nav = renderSidebar();
    expect(within(nav).getByRole("link", { name: "Integrations" })).toHaveAttribute("aria-current", "page");
  });

  it("is not active on /integrationsx", () => {
    pathname = "/integrationsx";
    const nav = renderSidebar();
    expect(within(nav).getByRole("link", { name: "Integrations" })).not.toHaveAttribute("aria-current");
  });

  it("Flows links to /flows and is active on /flows", () => {
    pathname = "/flows";
    const nav = renderSidebar();
    const link = within(nav).getByRole("link", { name: "Flows" });
    expect(link).toHaveAttribute("href", "/flows");
    expect(link).toHaveAttribute("aria-current", "page");
    expect(within(nav).getByRole("link", { name: "Dashboard" })).not.toHaveAttribute("aria-current");
  });

  it("Flows is active on a flow page", () => {
    pathname = "/flows/x";
    const nav = renderSidebar();
    expect(within(nav).getByRole("link", { name: "Flows" })).toHaveAttribute("aria-current", "page");
  });

  it("Flows is not active elsewhere", () => {
    const nav = renderSidebar();
    expect(within(nav).getByRole("link", { name: "Flows" })).not.toHaveAttribute("aria-current");
  });
});

describe("Sidebar collapse toggle (owner request 2026-12-01)", () => {
  function renderWith(props: { collapsed?: boolean; onToggleCollapsed?: () => void }) {
    mockFetch([{ match: (u) => u === "/api/profile", respond: () => ok(profile) }]);
    renderWithQuery(<SidebarContent {...props} />);
    return screen.getByRole("navigation", { name: "Main" });
  }

  it("shows no toggle in the mobile sheet (no handler)", () => {
    renderWith({});
    expect(screen.queryByRole("button", { name: SIDEBAR_COPY.collapse })).toBeNull();
    expect(screen.queryByRole("button", { name: SIDEBAR_COPY.expand })).toBeNull();
  });

  it("expanded: wordmark plus a collapse button that calls the handler", () => {
    const onToggle = vi.fn();
    renderWith({ onToggleCollapsed: onToggle });
    expect(screen.getByRole("link", { name: "Flow Motion" })).toBeInTheDocument();
    const button = screen.getByRole("button", { name: SIDEBAR_COPY.collapse });
    expect(button).toHaveAttribute("aria-expanded", "true");
    fireEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("collapsed: the Flow Motion mark is the expand button and labels stay readable to screen readers", () => {
    const onToggle = vi.fn();
    const nav = renderWith({ collapsed: true, onToggleCollapsed: onToggle });
    const button = screen.getByRole("button", { name: SIDEBAR_COPY.expand });
    expect(button.querySelector("[data-flow-mark]")).not.toBeNull();
    expect(screen.queryByRole("link", { name: "Flow Motion" })).toBeNull();
    const link = within(nav).getByRole("link", { name: "Flows" });
    expect(link).toHaveAttribute("title", "Flows");
    expect(within(link).getByText("Flows")).toHaveClass("sr-only");
    fireEvent.click(button);
    expect(onToggle).toHaveBeenCalledTimes(1);
  });

  it("shows Ctrl+B in the toggle title off macOS (R3c-7)", () => {
    Object.defineProperty(window.navigator, "platform", { value: "Win32", configurable: true });
    renderWith({ onToggleCollapsed: vi.fn() });
    expect(screen.getByRole("button", { name: SIDEBAR_COPY.collapse })).toHaveAttribute(
      "title",
      "Collapse sidebar (Ctrl+B)",
    );
  });

  it("shows ⌘B in the toggle title on macOS (R3c-7)", () => {
    Object.defineProperty(window.navigator, "platform", { value: "MacIntel", configurable: true });
    renderWith({ onToggleCollapsed: vi.fn() });
    expect(screen.getByRole("button", { name: SIDEBAR_COPY.collapse })).toHaveAttribute(
      "title",
      "Collapse sidebar (⌘B)",
    );
  });
});
