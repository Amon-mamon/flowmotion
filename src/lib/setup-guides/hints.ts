/**
 * Placeholder hints by role (docs/node-catalog.md "Setup guides (Phase 3d)",
 * D-96). The role comes from the node profile's `explain`; the setup guide
 * step reads "<role>. <hint> Used by <labels>.". Pure data.
 */

/** Fallback role, as `explainFlow` uses it. */
export const FALLBACK_ROLE = "A value to fill in";

export const PLACEHOLDER_HINTS: Readonly<Record<string, string>> = {
  "The base address of your API":
    "Use the address where your app runs, for example the domain your users open, with no slash at the end.",
  "The sender email address": "An address your email account is allowed to send from.",
  "The recipient email address": "The address that should receive these emails. Use your own while you test.",
  "The Slack channel to post in":
    "The channel name (for example #alerts) or its channel id. Invite the Slack app to that channel.",
  "The Telegram chat id": "The number of the chat or group; the Telegram section shows how to find it.",
  "The id of your Google spreadsheet":
    "Open the spreadsheet: the id is the long code in its address between /d/ and /edit.",
  "The sheet (tab) name": "The name of the tab at the bottom of the spreadsheet, for example Sheet1.",
  "The id of your Notion database": "The Notion section shows where to find it.",
  "The id of your Airtable base": "Open the base: the id in its address starts with app.",
  "The Airtable table name": "The table name exactly as Airtable shows it.",
  "The GitHub account or organization": "The user or organization that owns the repository.",
  "The GitHub repository name": "The repository name without the owner.",
  "A value used in the text of this step": "Replace it with the text you want there.",
  [FALLBACK_ROLE]: "Replace it with the right value for your setup.",
};

export function placeholderHint(role: string): string {
  return Object.hasOwn(PLACEHOLDER_HINTS, role)
    ? (PLACEHOLDER_HINTS[role] as string)
    : (PLACEHOLDER_HINTS[FALLBACK_ROLE] as string);
}
