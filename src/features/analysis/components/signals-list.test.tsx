import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SIGNAL_GROUP_PREVIEW, SignalsList } from "@/features/analysis/components/signals-list";
import type { Signal } from "@/features/analysis/schemas";

function dbWrite(i: number): Signal {
  return { kind: "db_write", label: `table${i}`, filePath: `src/db/seed.ts`, line: i + 1 } as Signal;
}

const messaging = { kind: "messaging", label: "resend", filePath: "src/lib/email.ts", line: 1 } as Signal;

describe("SignalsList (owner feedback 2026-12-01)", () => {
  it("does not stretch cards to the tallest card in the row", () => {
    const { container } = render(<SignalsList signals={[messaging, dbWrite(0)]} />);
    const grid = container.querySelector("[data-signal-group]")?.parentElement;
    expect(grid?.className).toContain("items-start");
  });

  it("shows the first items of a long group and expands on demand", () => {
    const writes = Array.from({ length: 20 }, (_, i) => dbWrite(i));
    const { container } = render(<SignalsList signals={[messaging, ...writes]} />);
    const group = container.querySelector('[data-signal-group="db_write"]') as HTMLElement;
    expect(within(group).getAllByRole("listitem")).toHaveLength(SIGNAL_GROUP_PREVIEW);

    const toggle = within(group).getByRole("button", { name: "Show all (20)" });
    expect(toggle).toHaveAttribute("aria-expanded", "false");
    fireEvent.click(toggle);
    expect(within(group).getAllByRole("listitem")).toHaveLength(20);
    expect(within(group).getByRole("button", { name: "Show less" })).toHaveAttribute("aria-expanded", "true");
  });

  it("has no toggle on a short group", () => {
    const { container } = render(<SignalsList signals={[messaging]} />);
    const group = container.querySelector('[data-signal-group="messaging"]') as HTMLElement;
    expect(within(group).queryByRole("button")).toBeNull();
    expect(screen.getByText("resend")).toBeInTheDocument();
  });
});
