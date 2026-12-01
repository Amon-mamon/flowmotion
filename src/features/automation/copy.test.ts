import { describe, expect, it } from "vitest";

import {
  ALL_CATEGORIES_LABEL,
  CATEGORY_DESCRIPTION,
  CATEGORY_LABEL,
  HOW_IT_WORKS_LABEL,
  SIZE_LABEL,
  SIZE_LEGEND,
  STARTS_WHEN_LABEL,
  STEPS_LABEL,
  WHAT_YOU_NEED_LABEL,
  WHY_IT_HELPS_LABEL,
} from "@/features/automation/copy";
import { AUTOMATION_CATEGORIES, AUTOMATION_SIZES } from "@/schemas/recommendation";

describe("automation category copy (design.md, exact)", () => {
  it("has a label and description for every category, in display order", () => {
    expect(Object.keys(CATEGORY_LABEL)).toEqual([...AUTOMATION_CATEGORIES]);
    expect(Object.keys(CATEGORY_DESCRIPTION)).toEqual([...AUTOMATION_CATEGORIES]);
  });

  it.each([
    ["reminders", "Reminders", "Nudges sent at the right time, such as due dates, renewals, and follow-ups."],
    [
      "notifications",
      "Notifications and alerts",
      "Messages to you or your team when something happens in your app.",
    ],
    ["reports", "Reports and summaries", "Scheduled digests and summaries of activity or data."],
    [
      "customer_emails",
      "Customer emails and onboarding",
      "Emails to your users, such as welcome messages, onboarding, and receipts.",
    ],
    [
      "data_sync",
      "Data sync",
      "Copies data between your app and tools like Google Sheets, Airtable, or Notion.",
    ],
    ["monitoring", "Monitoring and errors", "Checks for failures and errors, with alerts when something breaks."],
    ["approvals", "Approvals and workflows", "Multi-step processes that route items for review or a decision."],
    [
      "integrations",
      "Integrations and webhooks",
      "Connections that react to other services or call your own API.",
    ],
    ["other", "Other", "Automations that do not fit the groups above."],
  ] as const)("%s", (category, label, description) => {
    expect(CATEGORY_LABEL[category]).toBe(label);
    expect(CATEGORY_DESCRIPTION[category]).toBe(description);
  });
});

describe("automation size copy (design.md, exact)", () => {
  it("has a label for every size", () => {
    expect(Object.keys(SIZE_LABEL)).toEqual([...AUTOMATION_SIZES]);
  });

  it.each([
    ["quick", "Quick"],
    ["standard", "Standard"],
    ["advanced", "Advanced"],
  ] as const)("%s is %s", (size, label) => {
    expect(SIZE_LABEL[size]).toBe(label);
  });

  it("size legend and filter/disclosure labels are exact", () => {
    expect(SIZE_LEGEND).toBe(
      "Sizes are estimates. Quick: 2 to 3 steps and one service. Standard: 4 to 7 steps, two services, or one branch. Advanced: 8 or more steps, three or more services, or two or more branches.",
    );
    expect(ALL_CATEGORIES_LABEL).toBe("All");
    expect(HOW_IT_WORKS_LABEL).toBe("How it works");
    expect(STARTS_WHEN_LABEL).toBe("Starts when");
    expect(STEPS_LABEL).toBe("Steps");
    expect(WHAT_YOU_NEED_LABEL).toBe("What you need");
    expect(WHY_IT_HELPS_LABEL).toBe("Why it helps");
  });
});
