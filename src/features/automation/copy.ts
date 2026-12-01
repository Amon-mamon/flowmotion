import type { AutomationCategory, AutomationSize } from "@/schemas/recommendation";

/**
 * User-facing copy for automation categories, sizes, and the "How it works"
 * disclosure. Every string is exact from docs/design.md (Phase 3c); change
 * only with the architect.
 */

/** Category labels, in `AUTOMATION_CATEGORIES` display order (design.md). */
export const CATEGORY_LABEL: Readonly<Record<AutomationCategory, string>> = {
  reminders: "Reminders",
  notifications: "Notifications and alerts",
  reports: "Reports and summaries",
  customer_emails: "Customer emails and onboarding",
  data_sync: "Data sync",
  monitoring: "Monitoring and errors",
  approvals: "Approvals and workflows",
  integrations: "Integrations and webhooks",
  other: "Other",
};

/** Category one-line descriptions (design.md). */
export const CATEGORY_DESCRIPTION: Readonly<Record<AutomationCategory, string>> = {
  reminders: "Nudges sent at the right time, such as due dates, renewals, and follow-ups.",
  notifications: "Messages to you or your team when something happens in your app.",
  reports: "Scheduled digests and summaries of activity or data.",
  customer_emails: "Emails to your users, such as welcome messages, onboarding, and receipts.",
  data_sync: "Copies data between your app and tools like Google Sheets, Airtable, or Notion.",
  monitoring: "Checks for failures and errors, with alerts when something breaks.",
  approvals: "Multi-step processes that route items for review or a decision.",
  integrations: "Connections that react to other services or call your own API.",
  other: "Automations that do not fit the groups above.",
};

/** Size labels (design.md). */
export const SIZE_LABEL: Readonly<Record<AutomationSize, string>> = {
  quick: "Quick",
  standard: "Standard",
  advanced: "Advanced",
};

/** First filter chip label (design.md); the count follows in parentheses. */
export const ALL_CATEGORIES_LABEL = "All";

/** Muted legend under the filter chips (design.md, exact). */
export const SIZE_LEGEND =
  "Sizes are estimates. Quick: 2 to 3 steps and one service. Standard: 4 to 7 steps, two services, or one branch. Advanced: 8 or more steps, three or more services, or two or more branches.";

/** "How it works" disclosure labels (design.md, exact). */
export const HOW_IT_WORKS_LABEL = "How it works";
export const STARTS_WHEN_LABEL = "Starts when";
export const STEPS_LABEL = "Steps";
export const WHAT_YOU_NEED_LABEL = "What you need";
export const WHY_IT_HELPS_LABEL = "Why it helps";
