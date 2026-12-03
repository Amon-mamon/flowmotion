import { fireEvent, render, screen, within } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { SIGNAL_GROUP_PREVIEW, SignalsList } from "@/features/analysis/components/signals-list";
import type { Signal } from "@/features/analysis/schemas";

function dbWrite(i: number): Signal {
  return { kind: "db_write", label: `table${i}`, filePath: "src/db/seed.ts", line: i + 1 } as Signal;
}

const messaging = { kind: "messaging", label: "resend", filePath: "src/lib/email.ts", line: 1 } as Signal;

describe("SignalsList signal map (owner feedback 2026-12-01)", () => {
  it("shows one row per kind with its hint and a summary line", () => {
    render(<SignalsList signals={[messaging, dbWrite(0), dbWrite(1)]} />);
    expect(screen.getByText("3 signals across 2 kinds")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Messaging/ })).toBeInTheDocument();
    expect(screen.getByText("Email, chat and SMS services your app already uses.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: /^Database writes/ })).toBeInTheDocument();
  });

  it("uses singular words for one signal of one kind", () => {
    render(<SignalsList signals={[messaging]} />);
    expect(screen.getByText("1 signal across 1 kind")).toBeInTheDocument();
  });

  it("shows the first items of a long row and expands on demand", () => {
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

  it("has no toggle on a short row", () => {
    const { container } = render(<SignalsList signals={[messaging]} />);
    const group = container.querySelector('[data-signal-group="messaging"]') as HTMLElement;
    expect(within(group).queryByRole("button")).toBeNull();
    expect(screen.getByText("resend")).toBeInTheDocument();
  });

  it("shows no summary line when there are no signals", () => {
    render(<SignalsList signals={[]} />);
    expect(screen.queryByText(/across/)).toBeNull();
  });

  it("shows the Phase 3d 'Service libraries' row for dependency signals", () => {
    render(<SignalsList signals={[{ kind: "dependency", label: "resend", filePath: "package.json", line: null }]} />);
    expect(screen.getByRole("heading", { name: /^Service libraries/ })).toBeInTheDocument();
    expect(
      screen.getByText("Libraries for outside services, read from package.json. Names only."),
    ).toBeInTheDocument();
    expect(screen.getByText("resend")).toBeInTheDocument();
    expect(screen.getByText("package.json")).toBeInTheDocument();
  });
});
