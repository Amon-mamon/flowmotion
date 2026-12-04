import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { QueryClientProvider } from "@tanstack/react-query";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));

import { ApiError } from "@/features/api/client";
import {
  AiDisabledNotice,
  FailedNotice,
  ReconnectNotice,
  StaleNotice,
} from "@/features/analysis/components/analysis-notices";
import { AnalyzeErrorNotice } from "@/features/analysis/components/analyze-error-notice";
import { FilesSummary, totalSkipped } from "@/features/analysis/components/files-summary";
import { FindingsList } from "@/features/analysis/components/findings-list";
import { RecommendationsList } from "@/features/analysis/components/recommendations-list";
import { RiskBadge } from "@/features/analysis/components/risk-badge";
import { ServicesFound } from "@/features/analysis/components/services-found";
import { SeverityBadge } from "@/features/analysis/components/severity-badge";
import { SignalsList } from "@/features/analysis/components/signals-list";
import { COPY, SKIPPED_LABEL } from "@/features/analysis/copy";
import { SIZE_LEGEND } from "@/features/automation/copy";
import {
  detectedServices,
  doneAnalysis,
  doneFindings,
  doneRecommendations,
  fullCounts,
  zeroCounts,
} from "@/features/analysis/fixtures";
import type { Finding } from "@/features/analysis/schemas";
import { renderWithQuery } from "@/features/test-utils/render";

const reasonRow = (key: string) => document.querySelector(`[data-reason="${key}"]`) as HTMLElement | null;

describe("FilesSummary", () => {
  it("groups skipped files by reason with the design.md labels and sums them", () => {
    render(<FilesSummary counts={fullCounts} />);
    expect(within(reasonRow("denied")!).getByText(SKIPPED_LABEL.denied)).toBeInTheDocument();
    expect(reasonRow("denied")).toHaveTextContent("Blocked for safety9");
    expect(reasonRow("extension")).toHaveTextContent("Unsupported file type31");
    expect(reasonRow("size")).toHaveTextContent("Too large (over 200 KB)2");
    expect(reasonRow("cap")).toHaveTextContent("Over the 400-file limit18");
    expect(reasonRow("budget")).toHaveTextContent("Not sent to AI (size budget)7");
    // 9 + 31 + 2 + 18 = filesBlocked (60), plus 7 for the budget.
    expect(fullCounts.filesBlocked).toBe(60);
    expect(totalSkipped(fullCounts)).toBe(67);
    expect(screen.getByTestId("files-skipped")).toHaveTextContent("67");
    expect(screen.getByTestId("files-read")).toHaveTextContent("120");
    expect(screen.getByText(COPY.filesExplanation)).toBeInTheDocument();
  });

  it("hides the budget row when 0 and still shows the other reasons at 0", () => {
    render(<FilesSummary counts={zeroCounts} />);
    expect(reasonRow("budget")).toBeNull();
    expect(screen.queryByText(SKIPPED_LABEL.budget)).not.toBeInTheDocument();
    for (const key of ["denied", "extension", "size", "cap"]) {
      expect(reasonRow(key)).toHaveTextContent("0");
    }
    expect(screen.getByTestId("files-skipped")).toHaveTextContent("0");
  });
});

describe("FindingsList", () => {
  it("renders masked evidence in mono with category, location, and remediation", () => {
    render(<FindingsList findings={doneFindings} />);
    const evidence = screen.getAllByTestId("masked-evidence");
    expect(evidence.map((e) => e.textContent)).toEqual([
      "file present (not opened)",
      "Stripe secret key: sk…9Q",
      "NEXT_PUBLIC_SERVICE_ROLE_KEY",
      "debug flag",
    ]);
    expect(evidence[0]).toHaveClass("font-mono");
    expect(screen.getByText("Committed env file")).toBeInTheDocument();
    expect(screen.getByText("Client exposed secret")).toBeInTheDocument();
    expect(screen.getByText("backend/settings.py:22")).toBeInTheDocument();
    expect(screen.getByText(".env.production")).toBeInTheDocument();
    expect(screen.getByText("Move the key to an environment variable and rotate it.")).toBeInTheDocument();
  });

  it("keeps HTML-looking text literal (never rendered as HTML)", () => {
    const evil: Finding = {
      ...doneFindings[1]!,
      filePath: "<script>alert(1)</script>.ts",
      maskedEvidence: "<b>xx…yy</b>",
      remediation: '<a href="javascript:alert(1)">click</a>',
    };
    render(<FindingsList findings={[evil]} />);
    expect(screen.getByTestId("masked-evidence").textContent).toBe("<b>xx…yy</b>");
    expect(screen.getByText("<script>alert(1)</script>.ts:7")).toBeInTheDocument();
    expect(screen.getByText('<a href="javascript:alert(1)">click</a>')).toBeInTheDocument();
    expect(document.querySelector("b, script, a")).toBeNull();
  });

  it("caps very long evidence as a second guard", () => {
    render(<FindingsList findings={[{ ...doneFindings[1]!, maskedEvidence: "x".repeat(500) }]} />);
    expect(screen.getByTestId("masked-evidence").textContent!.length).toBeLessThanOrEqual(121);
  });

  it("groups by severity, high first", () => {
    render(<FindingsList findings={[...doneFindings].reverse()} />);
    expect(screen.getByRole("heading", { name: "High severity (2)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Medium severity (1)" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Low severity (1)" })).toBeInTheDocument();
    const groups = [...document.querySelectorAll("[data-severity-group]")].map((g) =>
      g.getAttribute("data-severity-group"),
    );
    expect(groups).toEqual(["high", "medium", "low"]);
  });

  it("empty state", () => {
    render(<FindingsList findings={[]} />);
    expect(screen.getByText("No secrets found in the files we read.")).toBeInTheDocument();
  });
});

describe("SeverityBadge", () => {
  it.each([
    ["high", "High"],
    ["medium", "Medium"],
    ["low", "Low"],
  ] as const)("%s shows an icon plus %s", (severity, label) => {
    const { container } = render(<SeverityBadge severity={severity} />);
    expect(screen.getByText(label)).toBeInTheDocument();
    expect(container.querySelector("svg")).not.toBeNull();
  });
});

describe("SeverityBadge (findings): outlined red, unchanged by D-36", () => {
  it.each(["high", "medium", "low"] as const)("%s uses the red outline, no risk token", (severity) => {
    const { container } = render(<SeverityBadge severity={severity} />);
    const badge = container.querySelector(`[data-severity="${severity}"]`) as HTMLElement;
    expect(badge.className).toContain("border-primary");
    expect(badge.className).toContain("text-primary");
    expect(badge.className).toContain("bg-transparent");
    expect(badge.className).not.toMatch(/risk-/);
  });
});

describe("RiskBadge (D-36)", () => {
  it.each([
    ["low", "Low risk", "risk-low"],
    ["medium", "Medium risk", "risk-medium"],
    ["high", "High risk", "risk-high"],
  ] as const)("%s renders an icon, %s, and the %s token outline", (risk, label, token) => {
    const { container } = render(<RiskBadge risk={risk} />);
    const badge = container.querySelector(`[data-risk="${risk}"]`) as HTMLElement;
    expect(badge.textContent).toBe(label);
    expect(badge.querySelector("svg")).not.toBeNull();
    expect(badge.className).toContain(`border-${token}`);
    expect(badge.className).toContain(`text-${token}`);
    expect(badge.className).toContain("bg-transparent");
    expect(badge.className).toContain("rounded-lg");
    // The outline variant's neutral border/text are overridden by the token.
    expect(badge.className).not.toContain("border-border");
    expect(badge.className).not.toContain("text-foreground");
  });

  it("Low risk is not the red token", () => {
    const { container } = render(<RiskBadge risk="low" />);
    const badge = container.querySelector("[data-risk=low]") as HTMLElement;
    const classes = badge.className.split(/\s+/);
    for (const red of ["border-risk-high", "text-risk-high", "border-primary", "text-primary", "border-destructive", "text-destructive"]) {
      expect(classes).not.toContain(red);
    }
  });
});

describe("SignalsList", () => {
  it("keeps HTML-looking labels literal", () => {
    render(<SignalsList signals={[{ kind: "route", filePath: "a.ts", line: 1, label: "<i>GET /x</i>" }]} />);
    expect(screen.getByText("<i>GET /x</i>")).toBeInTheDocument();
    expect(document.querySelector("i")).toBeNull();
    expect(screen.getByText("a.ts:1")).toBeInTheDocument();
  });

  it("shows the design.md heading for every kind present", () => {
    render(<SignalsList signals={doneAnalysis.signals} />);
    for (const heading of [
      "Routes",
      "Webhooks",
      "Schedules",
      "Messaging",
      "Database writes",
      "CI workflows",
      "Environment variables",
    ]) {
      expect(screen.getByRole("heading", { name: new RegExp(`^${heading}`) })).toBeInTheDocument();
    }
    expect(screen.getByText("vercel.json")).toBeInTheDocument();
  });
});

const listProps = { projectId: "project-1", analysisCommitSha: null };

describe("RecommendationsList", () => {
  it("shows title, trigger, confidence, credentials, risk, source files, rationale", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    const card = document.querySelector(`[data-recommendation="${doneRecommendations[1]!.id}"]`) as HTMLElement;
    const c = within(card);
    expect(c.getByText("Nightly order summary email")).toBeInTheDocument();
    expect(c.getByText("Schedule")).toBeInTheDocument();
    expect(c.getByText("74% confidence")).toBeInTheDocument();
    expect(c.getByText("SMTP")).toBeInTheDocument();
    expect(c.getByText("Postgres")).toBeInTheDocument();
    expect(c.getByText("Medium risk")).toBeInTheDocument();
    // Recommendation cards use the RiskBadge, never the finding severity badge (D-36).
    expect(card.querySelector("[data-risk=medium]")).not.toBeNull();
    expect(card.querySelector("[data-severity]")).toBeNull();
    expect(c.queryByText(/Risk:/)).toBeNull();
    expect(c.getByText("src/server/orders.ts")).toBeInTheDocument();
    expect(c.getByText(/A cron entry in vercel.json/)).toBeInTheDocument();
  });

  it("has no checkbox or selected bar; each card has its own live Generate flow button (D-42)", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    expect(screen.queryByRole("checkbox")).not.toBeInTheDocument();
    expect(screen.queryByTestId("selected-count")).not.toBeInTheDocument();
    const buttons = screen.getAllByRole("button", { name: "Generate flow" });
    expect(buttons).toHaveLength(doneRecommendations.length);
    for (const button of buttons) {
      expect(button).toBeEnabled();
      expect(button).not.toHaveAttribute("aria-describedby");
    }
  });

  it("flow rows come from flows (D-133): generating and ready rows, no action button", () => {
    const flowId = "7d1e2f3a-6666-4f6f-8a6f-000000000001";
    renderWithQuery(
      <RecommendationsList
        recommendations={[
          {
            ...doneRecommendations[0]!,
            status: "selected",
            flowId,
            flows: [{ platform: "n8n", flowId, status: "generating" }],
            howItWorks: null,
          },
          {
            ...doneRecommendations[1]!,
            status: "generated",
            flowId,
            flows: [{ platform: "n8n", flowId, status: "ready" }],
            howItWorks: null,
          },
        ]}
        {...listProps}
      />,
    );
    expect(screen.getByText("Generating")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View n8n flow progress" })).toHaveAttribute("href", `/flows/${flowId}`);
    expect(screen.getByText("Flow ready")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "View n8n flow" })).toHaveAttribute("href", `/flows/${flowId}`);
    // Only the filter chips are buttons on the page; the cards have no action button.
    for (const card of document.querySelectorAll("[data-recommendation]")) {
      expect(within(card as HTMLElement).queryByRole("button")).not.toBeInTheDocument();
    }
  });

  it("keeps model text literal", () => {
    renderWithQuery(
      <RecommendationsList
        recommendations={[{ ...doneRecommendations[0]!, title: "<h1>Pwn</h1>", rationale: "<em>x</em> because" }]}
        {...listProps}
      />,
    );
    expect(screen.getByText("<h1>Pwn</h1>")).toBeInTheDocument();
    expect(screen.getByText("<em>x</em> because")).toBeInTheDocument();
    expect(document.querySelector("h1, em")).toBeNull();
  });

  it("empty state", () => {
    renderWithQuery(<RecommendationsList recommendations={[]} {...listProps} />);
    expect(screen.getByText("No automations found")).toBeInTheDocument();
  });
});

describe("RecommendationsList Phase 5a: Builds in (OC-26)", () => {
  it("each card shows Builds in with an n8n tag (accessible text Platform: n8n)", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    const lines = screen.getAllByTestId("builds-in");
    expect(lines).toHaveLength(doneRecommendations.length);
    for (const line of lines) {
      expect(within(line).getByText("Builds in")).toBeInTheDocument();
      const tags = line.querySelectorAll("[data-platform-tag]");
      expect(tags).toHaveLength(1);
      expect(tags[0]!.textContent).toBe("Platform: n8n");
    }
    // Coming-soon platforms are never on the card.
    expect(document.querySelector('[data-platform-tag="make"]')).toBeNull();
  });

  it("no supported entry: the muted none line, and Generate flow still opens the pop-up", () => {
    renderWithQuery(
      <RecommendationsList
        recommendations={[
          {
            ...doneRecommendations[0]!,
            platformSupport: [
              { platform: "n8n", supported: false, reason: "Needs branching" },
              { platform: "make", supported: false, reason: "Coming soon" },
              { platform: "activepieces", supported: false, reason: "Coming soon" },
              { platform: "zapier", supported: false, reason: "Coming soon" },
            ],
          },
        ]}
        {...listProps}
      />,
    );
    const line = screen.getByTestId("builds-in");
    expect(line.textContent).toBe("No available platform can build this yet.");
    expect(line.querySelector("[data-platform-tag]")).toBeNull();
    expect(screen.getByRole("button", { name: "Generate flow" })).toBeEnabled();
  });
});

describe("RecommendationsList Phase 3c: categories, sizes, filters", () => {
  const groupNames = () =>
    [...document.querySelectorAll("[data-category-group]")].map((group) =>
      group.getAttribute("data-category-group"),
    );
  const filterChips = () =>
    within(screen.getByRole("group", { name: "Filter recommendations by category" })).getAllByRole("button");
  const cardFor = (id: string) => document.querySelector(`[data-recommendation="${id}"]`) as HTMLElement;

  it("renders filter chips with exact counts and hides categories with no cards", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    expect(filterChips().map((chip) => chip.textContent)).toEqual([
      "All (6)",
      "Reminders (1)",
      "Notifications and alerts (1)",
      "Reports and summaries (1)",
      "Data sync (1)",
      "Monitoring and errors (1)",
      "Other (1)",
    ]);
    expect(screen.queryByRole("button", { name: "Customer emails and onboarding (0)" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Approvals and workflows (0)" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Integrations and webhooks (0)" })).toBeNull();
    const all = screen.getByRole("button", { name: "All (6)" });
    expect(all).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Reminders (1)" })).toHaveAttribute("aria-pressed", "false");
  });

  it("selecting a chip filters to that category and All restores every group", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    expect(groupNames()).toHaveLength(6);

    fireEvent.click(screen.getByRole("button", { name: "Reminders (1)" }));
    expect(groupNames()).toEqual(["reminders"]);
    expect(document.querySelectorAll("[data-recommendation]")).toHaveLength(1);
    expect(screen.getByRole("button", { name: "Reminders (1)" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "All (6)" })).toHaveAttribute("aria-pressed", "false");

    fireEvent.click(screen.getByRole("button", { name: "All (6)" }));
    expect(groupNames()).toHaveLength(6);
    expect(document.querySelectorAll("[data-recommendation]")).toHaveLength(6);
  });

  it("groups cards in AUTOMATION_CATEGORIES display order with heading and description", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    expect(groupNames()).toEqual([
      "reminders",
      "notifications",
      "reports",
      "data_sync",
      "monitoring",
      "other",
    ]);
    const reminders = document.querySelector('[data-category-group="reminders"]') as HTMLElement;
    expect(within(reminders).getByRole("heading", { name: "Reminders" })).toBeInTheDocument();
    expect(
      within(reminders).getByText("Nudges sent at the right time, such as due dates, renewals, and follow-ups."),
    ).toBeInTheDocument();
    const reports = document.querySelector('[data-category-group="reports"]') as HTMLElement;
    expect(within(reports).getByRole("heading", { name: "Reports and summaries" })).toBeInTheDocument();
    expect(
      within(reports).getByText("Scheduled digests and summaries of activity or data."),
    ).toBeInTheDocument();
  });

  it("card titles are h4 under each group's h3 (R3c-3)", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    for (const group of document.querySelectorAll("[data-category-group]")) {
      expect(group.querySelectorAll("h3")).toHaveLength(1);
      expect(group.querySelectorAll("h4")).toHaveLength(group.querySelectorAll("[data-recommendation]").length);
    }
    for (const card of document.querySelectorAll("[data-recommendation]")) {
      expect(within(card as HTMLElement).getAllByRole("heading", { level: 4 })).toHaveLength(1);
    }
  });

  it("falls back to All when the selected category disappears from the list (R3c-5)", () => {
    const { client, rerender } = renderWithQuery(
      <RecommendationsList recommendations={doneRecommendations} {...listProps} />,
    );
    fireEvent.click(screen.getByRole("button", { name: "Reminders (1)" }));
    expect(groupNames()).toEqual(["reminders"]);

    const other = doneRecommendations[5]!;
    rerender(
      <QueryClientProvider client={client}>
        <RecommendationsList recommendations={[other]} {...listProps} />
      </QueryClientProvider>,
    );
    expect(screen.getByRole("button", { name: "All (1)" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.queryByRole("button", { name: /^Reminders/ })).toBeNull();
    expect(groupNames()).toEqual(["other"]);
    expect(document.querySelectorAll("[data-recommendation]")).toHaveLength(1);
  });

  it("shows the size legend once above the groups", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    expect(screen.getByTestId("size-legend").textContent).toBe(SIZE_LEGEND);
  });

  it("card badges: category badge, and size badge only when sizeEstimate is set", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    const quick = cardFor(doneRecommendations[0]!.id);
    expect(quick.querySelector("[data-category=notifications]")).not.toBeNull();
    expect(quick.querySelector("[data-size=quick]")).not.toBeNull();
    expect(within(quick).getByText("Notifications and alerts")).toBeInTheDocument();
    expect(within(quick).getByText("Quick")).toBeInTheDocument();

    const legacy = cardFor(doneRecommendations[5]!.id);
    expect(legacy.querySelector("[data-size]")).toBeNull();
  });

  it("legacy card (other, no size, no howItWorks) keeps its description and has no disclosure", () => {
    const legacy = doneRecommendations[5]!;
    renderWithQuery(<RecommendationsList recommendations={[legacy]} {...listProps} />);
    const card = cardFor(legacy.id);
    expect(within(card).getByText("Other")).toBeInTheDocument();
    expect(card.querySelector("[data-category=other]")).not.toBeNull();
    expect(card.querySelector("[data-size]")).toBeNull();
    expect(within(card).queryByRole("button", { name: "How it works" })).toBeNull();
    expect(within(card).getByText(legacy.description)).toBeInTheDocument();
  });

  it("How it works toggles aria-expanded and shows trigger, numbered steps, needs, and benefit", () => {
    const rec = doneRecommendations[1]!;
    renderWithQuery(<RecommendationsList recommendations={[rec]} {...listProps} />);
    const card = cardFor(rec.id);
    const button = within(card).getByRole("button", { name: "How it works" });
    expect(button).toHaveAttribute("aria-expanded", "false");
    const panel = document.getElementById(button.getAttribute("aria-controls")!);
    expect(panel).toHaveAttribute("hidden");

    fireEvent.click(button);
    expect(button).toHaveAttribute("aria-expanded", "true");
    expect(panel).not.toHaveAttribute("hidden");
    expect(within(card).getByText("Starts when")).toBeInTheDocument();
    expect(within(card).getByText(rec.howItWorks!.trigger)).toBeInTheDocument();
    expect(within(card).getByText("Steps")).toBeInTheDocument();
    const steps = card.querySelector("ol") as HTMLOListElement;
    expect([...steps.querySelectorAll("li")].map((li) => li.textContent)).toEqual(rec.howItWorks!.steps);
    expect(within(card).getByText("What you need")).toBeInTheDocument();
    expect(within(card).getByText(rec.howItWorks!.requirements[0]!)).toBeInTheDocument();
    expect(within(card).getByText("Why it helps")).toBeInTheDocument();
    expect(within(card).getByText(rec.howItWorks!.benefit)).toBeInTheDocument();
  });

  it("keeps the controlled panel in the DOM and hidden while collapsed (R3c-4)", () => {
    const rec = doneRecommendations[1]!;
    renderWithQuery(<RecommendationsList recommendations={[rec]} {...listProps} />);
    const card = cardFor(rec.id);
    const button = within(card).getByRole("button", { name: "How it works" });
    const panelId = button.getAttribute("aria-controls")!;
    const collapsed = document.getElementById(panelId);
    expect(collapsed).not.toBeNull();
    expect(collapsed).toHaveAttribute("hidden");

    fireEvent.click(button);
    const expanded = document.getElementById(panelId);
    expect(expanded).not.toBeNull();
    expect(expanded).not.toHaveAttribute("hidden");
  });

  it("omits What you need when requirements is empty", () => {
    const rec = {
      ...doneRecommendations[1]!,
      howItWorks: {
        trigger: "When a new order is created in the app.",
        steps: ["Read the order", "Check the total", "Send the message"],
        requirements: [],
        benefit: "The team hears about orders without checking a screen.",
      },
    };
    renderWithQuery(<RecommendationsList recommendations={[rec]} {...listProps} />);
    const card = cardFor(rec.id);
    fireEvent.click(within(card).getByRole("button", { name: "How it works" }));
    expect(within(card).getByText("Steps")).toBeInTheDocument();
    expect(within(card).queryByText("What you need")).toBeNull();
    expect(within(card).getByText("Why it helps")).toBeInTheDocument();
  });

  it("renders a step containing <b>x</b> literally", () => {
    const rec = {
      ...doneRecommendations[1]!,
      howItWorks: {
        trigger: "When a new order is created in the app.",
        steps: ["Read <b>x</b> from the order", "Check the total", "Send the message"],
        requirements: [],
        benefit: "The team hears about orders without checking a screen.",
      },
    };
    renderWithQuery(<RecommendationsList recommendations={[rec]} {...listProps} />);
    const card = cardFor(rec.id);
    fireEvent.click(within(card).getByRole("button", { name: "How it works" }));
    expect(within(card).getByText("Read <b>x</b> from the order")).toBeInTheDocument();
    expect(card.querySelector("b")).toBeNull();
  });

  it("empty list shows no chips, legend, or groups", () => {
    renderWithQuery(<RecommendationsList recommendations={[]} {...listProps} />);
    expect(screen.getByText("No automations found")).toBeInTheDocument();
    expect(screen.queryByRole("group", { name: "Filter recommendations by category" })).toBeNull();
    expect(screen.queryByTestId("size-legend")).toBeNull();
    expect(document.querySelectorAll("[data-category-group]")).toHaveLength(0);
  });
});

describe("ServicesFound (design.md, Phase 3d)", () => {
  it("shows the label, provider names in API order, evidence titles, and the helper", () => {
    render(<ServicesFound services={detectedServices} />);
    expect(screen.getByText("Services found in your app")).toBeInTheDocument();
    const tags = screen.getAllByRole("listitem");
    expect(tags.map((tag) => tag.textContent)).toEqual([
      "Email (SMTP) via Resend",
      "Postgres via Supabase",
    ]);
    expect(tags[0]).toHaveAttribute("title", "Found: resend, RESEND_API_KEY");
    expect(tags[1]).toHaveAttribute("title", "Found: supabase, @supabase/supabase-js");
    expect(
      screen.getByText("Recommendations that use only these services are marked Ready."),
    ).toBeInTheDocument();
  });

  it("shows the single muted sentence when no services were found", () => {
    render(<ServicesFound services={[]} />);
    expect(
      screen.getByText(
        "Flow Motion found no outside services in the files it read. Recommendations that need one are marked Needs setup.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("keeps an HTML-looking evidence name literal in the title", () => {
    const { container } = render(
      <ServicesFound services={[{ ...detectedServices[0]!, evidence: ["<b>x</b>"] }]} />,
    );
    expect(screen.getByRole("listitem")).toHaveAttribute("title", "Found: <b>x</b>");
    expect(container.querySelector("b")).toBeNull();
  });
});

describe("RecommendationsList Phase 3d: readiness and setup filter", () => {
  const setupChips = () =>
    within(screen.getByRole("group", { name: "Filter by setup" })).getAllByRole("button");
  const categoryChips = () =>
    within(screen.getByRole("group", { name: "Filter recommendations by category" })).getAllByRole(
      "button",
    );
  const groupNames = () =>
    [...document.querySelectorAll("[data-category-group]")].map((group) =>
      group.getAttribute("data-category-group"),
    );
  const cardFor = (id: string) => document.querySelector(`[data-recommendation="${id}"]`) as HTMLElement;

  it("shows the readiness badge in the badge row and the readiness line under the description", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    const needs = cardFor(doneRecommendations[0]!.id);
    expect(needs.querySelector("[data-readiness=needs_setup]")).not.toBeNull();
    expect(within(needs).getByText("Needs setup")).toBeInTheDocument();
    expect(within(needs).getByTestId("readiness-line")).toHaveTextContent("New service: Slack");

    const ready = cardFor(doneRecommendations[1]!.id);
    expect(ready.querySelector("[data-readiness=ready]")).not.toBeNull();
    expect(within(ready).getByTestId("readiness-line")).toHaveTextContent(
      "No new account needed. Uses Email (SMTP) and Postgres from your app.",
    );

    const none = cardFor(doneRecommendations[2]!.id);
    expect(within(none).getByTestId("readiness-line")).toHaveTextContent("No new account needed.");
  });

  it("setup chips show exact counts over the whole list and hide a zero level", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    expect(setupChips().map((chip) => chip.textContent)).toEqual([
      "Any (6)",
      "Ready (3)",
      "Needs setup (3)",
    ]);
    expect(screen.getByRole("button", { name: "Any (6)" })).toHaveAttribute("aria-pressed", "true");

    cleanup();
    renderWithQuery(
      <RecommendationsList recommendations={[doneRecommendations[1]!]} {...listProps} />,
    );
    expect(setupChips().map((chip) => chip.textContent)).toEqual(["Any (1)", "Ready (1)"]);
    expect(screen.queryByRole("button", { name: /^Needs setup/ })).toBeNull();
  });

  it("Ready shows only ready cards and the category chips recount", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    fireEvent.click(screen.getByRole("button", { name: "Ready (3)" }));
    expect(screen.getByRole("button", { name: "Ready (3)" })).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelectorAll("[data-recommendation]")).toHaveLength(3);
    for (const card of document.querySelectorAll("[data-recommendation]")) {
      expect(card.querySelector("[data-readiness=ready]")).not.toBeNull();
    }
    expect(categoryChips().map((chip) => chip.textContent)).toEqual([
      "All (3)",
      "Reports and summaries (1)",
      "Data sync (1)",
      "Other (1)",
    ]);
    expect(groupNames()).toEqual(["reports", "data_sync", "other"]);
  });

  it("Needs setup filters to needs-setup cards", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    fireEvent.click(screen.getByRole("button", { name: "Needs setup (3)" }));
    expect(document.querySelectorAll("[data-recommendation]")).toHaveLength(3);
    for (const card of document.querySelectorAll("[data-recommendation]")) {
      expect(card.querySelector("[data-readiness=needs_setup]")).not.toBeNull();
    }
    expect(groupNames()).toEqual(["reminders", "notifications", "monitoring"]);
  });

  it("an empty combination shows the message and Show all resets both filters", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    fireEvent.click(screen.getByRole("button", { name: "Reports and summaries (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Needs setup (3)" }));
    expect(screen.getByText("No recommendations match these filters.")).toBeInTheDocument();
    expect(document.querySelectorAll("[data-recommendation]")).toHaveLength(0);

    fireEvent.click(screen.getByRole("button", { name: "Show all" }));
    expect(screen.getByRole("button", { name: "All (6)" })).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByRole("button", { name: "Any (6)" })).toHaveAttribute("aria-pressed", "true");
    expect(document.querySelectorAll("[data-recommendation]")).toHaveLength(6);
  });

  it("keeps the selected category chip visible with (0) while the Setup filter hides it (R3d-1)", () => {
    renderWithQuery(<RecommendationsList recommendations={doneRecommendations} {...listProps} />);
    fireEvent.click(screen.getByRole("button", { name: "Reports and summaries (1)" }));
    fireEvent.click(screen.getByRole("button", { name: "Needs setup (3)" }));

    const chip = screen.getByRole("button", { name: "Reports and summaries (0)" });
    expect(chip).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("No recommendations match these filters.")).toBeInTheDocument();
    expect(categoryChips().map((button) => button.textContent)).toEqual([
      "All (3)",
      "Reminders (1)",
      "Notifications and alerts (1)",
      "Reports and summaries (0)",
      "Monitoring and errors (1)",
    ]);
  });

  it("ready cards come first inside a group, otherwise API order (stable)", () => {
    const needs = { ...doneRecommendations[0]!, category: "notifications" as const };
    const ready = { ...doneRecommendations[1]!, category: "notifications" as const };
    renderWithQuery(<RecommendationsList recommendations={[needs, ready]} {...listProps} />);
    const group = document.querySelector('[data-category-group="notifications"]') as HTMLElement;
    const order = [...group.querySelectorAll("[data-recommendation]")].map((card) =>
      card.getAttribute("data-recommendation"),
    );
    expect(order).toEqual([ready.id, needs.id]);
  });
});

describe("Notices (exact design.md copy)", () => {
  it("AI disabled: plain notice, no button", () => {
    render(<AiDisabledNotice />);
    expect(
      screen.getByText(
        "AI analysis is not enabled yet. Security findings and detected signals are shown above. Recommendations will appear here once AI analysis is turned on.",
      ),
    ).toBeInTheDocument();
    expect(screen.queryByRole("button")).toBeNull();
    expect(screen.queryByRole("alert")).toBeNull();
  });

  it("reconnect", () => {
    render(<ReconnectNotice />);
    expect(screen.getByText("Reconnect GitHub to analyze")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Reconnect GitHub" })).toHaveAttribute("href", "/api/github/authorize");
    expect(
      screen.getByText(
        "If this repository is on someone else's personal GitHub account, Flow Motion can no longer analyze it. Its past results stay here until you delete the project.",
      ),
    ).toBeInTheDocument();
  });

  it("stale", () => {
    render(<StaleNotice />);
    expect(screen.getByText("New commits since the last analysis")).toBeInTheDocument();
  });

  it.each([
    ["GITHUB_ACCESS_LOST", "Flow Motion can no longer read this repository. Reconnect GitHub and try again."],
    [
      "MODEL_OUTPUT_INVALID",
      "The AI returned an answer we could not use. Your security findings are saved below. Try analyzing again.",
    ],
    [
      "AI_UNAVAILABLE",
      "The AI service did not respond. Your security findings and detected signals are saved below. Try again later.",
    ],
    ["INTERNAL", "Something went wrong during analysis. Try again."],
    [null, "Something went wrong during analysis. Try again."],
  ] as const)("failed %s", (code, text) => {
    render(<FailedNotice errorCode={code} onRetry={() => {}} />);
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Retry analysis" })).toBeInTheDocument();
  });

  it.each([
    ["DAILY_CAP_REACHED", 429, "Daily limit reached (10 analyses per day). It resets at 00:00 UTC."],
    ["RATE_LIMITED", 429, "Too many requests, try again in a minute"],
    ["INTERNAL", 500, "Something went wrong. Try again."],
  ] as const)("analyze error %s", (code, status, text) => {
    render(<AnalyzeErrorNotice error={new ApiError(code, "server text", status)} />);
    expect(screen.getByText(text)).toBeInTheDocument();
    expect(screen.queryByText("server text")).toBeNull();
    expect(screen.queryByText(/upgrade|plan|pricing|credits/i)).toBeNull();
  });

  it("analyze VALIDATION_ERROR shows the server message as plain text", () => {
    render(<AnalyzeErrorNotice error={new ApiError("VALIDATION_ERROR", "<b>An analysis is already running</b>", 400)} />);
    expect(screen.getByText("<b>An analysis is already running</b>")).toBeInTheDocument();
    expect(document.querySelector("b")).toBeNull();
  });
});

describe("AnalyzeErrorNotice GITHUB_REFRESH_REQUIRED (D-22)", () => {
  it("shows the refresh notice with the link", () => {
    render(<AnalyzeErrorNotice error={new ApiError("GITHUB_REFRESH_REQUIRED", "x", 403)} />);
    expect(
      screen.getByText(
        "Flow Motion needs to re-check which repositories you can access on GitHub. This happens at least once a day.",
      ),
    ).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Refresh repository access" })).toHaveAttribute(
      "href",
      "/api/github/authorize",
    );
  });
});
