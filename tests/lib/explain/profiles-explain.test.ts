// @vitest-environment node
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

import { ALLOWED_NODE_TYPES, NODE_TYPE_PREFIX, type AllowedNodeType } from "@/lib/n8n-catalog/allowlist";
import { NODE_PROFILES } from "@/lib/n8n-catalog/profiles";
import type { NodeExplanation } from "@/lib/n8n-catalog/profiles/types";

/** docs/node-catalog.md "Plain-language explanations" (D-75): one exact sentence per profile. */

const doc = readFileSync(resolve(process.cwd(), "docs", "node-catalog.md"), "utf8");
const from = doc.indexOf("## Plain-language explanations");
const to = doc.indexOf("\n## ", from + 5);
const section = doc.slice(from, to);
const docTypes = [...section.matchAll(/^\| `([A-Za-z0-9]+)` \|/gm)].map((match) => `${NODE_TYPE_PREFIX}${match[1]}`);

const TEXT_ROLE = "A value used in the text of this step";

const explain = (name: string, params: unknown): NodeExplanation =>
  NODE_PROFILES[`${NODE_TYPE_PREFIX}${name}` as AllowedNodeType].explain(params);

describe("every profile has explain", () => {
  it("the index has explain for all 32 types, matching the node-catalog.md table", () => {
    expect(Object.keys(NODE_PROFILES)).toHaveLength(32);
    expect([...docTypes].sort()).toEqual([...ALLOWED_NODE_TYPES].sort());
    for (const type of ALLOWED_NODE_TYPES) expect(typeof NODE_PROFILES[type].explain).toBe("function");
  });

  it("explain parses params first (invalid params throw)", () => {
    expect(() => explain("slack", { channel: "#general", text: "hi" })).toThrow();
  });

  it("caps text at 1,000 characters", () => {
    const long = "x".repeat(200);
    const conditions = Array.from({ length: 5 }, () => ({ left: long, op: "equals", right: long }));
    const result = explain("if", { conditions, combine: "and" });
    expect(result.text.length).toBeLessThanOrEqual(1000);
  });
});

describe("sentences (exact text)", () => {
  const cases: [string, unknown, NodeExplanation][] = [
    ["manualTrigger", {}, { text: "Starts when you click Execute workflow in n8n.", effect: null, placeholders: [] }],
    [
      "webhook",
      { path: "orders", method: "POST", respond: "immediately" },
      {
        text: "Starts when a service sends a POST request to this flow's webhook URL (path orders). n8n answers at once.",
        effect: null,
        placeholders: [],
      },
    ],
    [
      "scheduleTrigger",
      { cron: "0 8 * * 1-5" },
      { text: "Starts every weekday at 08:00, in your n8n time zone.", effect: null, placeholders: [] },
    ],
    [
      "respondToWebhook",
      { statusCode: 200, body: [{ name: "ok", value: true }, { name: "message", value: "Saved" }] },
      {
        text: "Answers the caller with status 200 and the fields ok and message.",
        effect: { kind: "repliesToCaller", target: "Status 200 with the fields ok and message" },
        placeholders: [],
      },
    ],
    [
      "if",
      { conditions: [{ left: "{{ $json.status }}", op: "equals", right: "paid" }], combine: "and" },
      {
        text: 'Checks whether "{status}" is "paid". Matching items go down the true path, the rest down the false path.',
        effect: null,
        placeholders: [],
      },
    ],
    [
      "filter",
      { conditions: [{ left: "{{ $json.total }}", op: "gt", right: 10 }, { left: "{{ $json.vip }}", op: "isTrue" }], combine: "or" },
      { text: 'Keeps only items where "{total}" is greater than 10 or "{vip}" is true and drops the rest.', effect: null, placeholders: [] },
    ],
    [
      "switch",
      { value: "{{ $json.priority }}", cases: ["high", "low", 3], fallback: true },
      {
        text: 'Sends each item down a path by "{priority}": "high", "low" and 3, or down the fallback path when nothing matches.',
        effect: null,
        placeholders: [],
      },
    ],
    [
      "set",
      { fields: [{ name: "team", value: "YOUR_TEAM_NAME" }], keepOtherFields: false },
      {
        text: "Sets the fields team and drops all other fields.",
        effect: null,
        placeholders: [{ token: "YOUR_TEAM_NAME", role: TEXT_ROLE }],
      },
    ],
    ["merge", { mode: "append" }, { text: "Combines the items from both incoming paths into one list.", effect: null, placeholders: [] }],
    [
      "splitInBatches",
      { batchSize: 10 },
      { text: "Works through the items 10 at a time, repeating the loop path until all are done.", effect: null, placeholders: [] },
    ],
    ["splitOut", { field: "body.items" }, { text: "Turns each entry of the list field body.items into its own item.", effect: null, placeholders: [] }],
    ["aggregate", { as: "rows" }, { text: "Collects all items into one item with the list field rows.", effect: null, placeholders: [] }],
    [
      "sort",
      { by: [{ field: "total", order: "desc" }, { field: "name", order: "asc" }] },
      { text: "Sorts the items by total (descending) and name (ascending).", effect: null, placeholders: [] },
    ],
    ["limit", { maxItems: 1, keep: "last" }, { text: "Keeps only the last 1 item.", effect: null, placeholders: [] }],
    ["removeDuplicates", { fields: [] }, { text: "Removes items that are exact duplicates.", effect: null, placeholders: [] }],
    [
      "renameKeys",
      { keys: [{ from: "e_mail", to: "email" }] },
      { text: "Renames e_mail to email.", effect: null, placeholders: [] },
    ],
    [
      "dateTime",
      { operation: "format", value: "{{ $json.createdAt }}", format: "iso", as: "when" },
      { text: 'Formats "{createdAt}" as an ISO date into the field when.', effect: null, placeholders: [] },
    ],
    ["wait", { seconds: 120 }, { text: "Waits 2 minutes before continuing.", effect: null, placeholders: [] }],
    ["noOp", {}, { text: "Does nothing; it only joins paths or marks a point in the flow.", effect: null, placeholders: [] }],
    [
      "stopAndError",
      { message: "Order {{ $json.id }} is missing" },
      { text: 'Stops the flow with the error "Order {id} is missing".', effect: null, placeholders: [] },
    ],
    [
      "httpRequest",
      {
        method: "POST",
        baseUrl: "YOUR_API_URL",
        path: "/orders/{{ $json.id }}",
        query: [{ name: "source", value: "n8n" }],
        jsonBody: [{ name: "status", value: "done" }, { name: "note", value: "x" }],
      },
      {
        text: 'Sends a POST request to "/orders/{id}" on your API (YOUR_API_URL) with the query fields source and a JSON body with the fields status and note. It uses the fields id.',
        effect: { kind: "callsExternal", target: "POST YOUR_API_URL/orders/{id}" },
        placeholders: [{ token: "YOUR_API_URL", role: "The base address of your API" }],
      },
    ],
    [
      "emailSend",
      { from: "YOUR_SENDER_EMAIL", to: "YOUR_TEAM_EMAIL", subject: "New order {{ $json.id }}", text: "Body" },
      {
        text: 'Sends an email from YOUR_SENDER_EMAIL to YOUR_TEAM_EMAIL with the subject "New order {id}" and the text "Body". It uses the fields id.',
        effect: { kind: "sendsMessages", target: "Email to YOUR_TEAM_EMAIL" },
        placeholders: [
          { token: "YOUR_SENDER_EMAIL", role: "The sender email address" },
          { token: "YOUR_TEAM_EMAIL", role: "The recipient email address" },
        ],
      },
    ],
    [
      "slack",
      { channel: "YOUR_SLACK_CHANNEL", text: "New order {{ $json.id }}" },
      {
        text: 'Posts the message "New order {id}" to your Slack channel YOUR_SLACK_CHANNEL. It uses the fields id.',
        effect: { kind: "sendsMessages", target: "Slack channel YOUR_SLACK_CHANNEL" },
        placeholders: [{ token: "YOUR_SLACK_CHANNEL", role: "The Slack channel to post in" }],
      },
    ],
    [
      "discord",
      { text: "Deploy done" },
      {
        text: 'Posts the message "Deploy done" to the channel of your Discord webhook.',
        effect: { kind: "sendsMessages", target: "Discord channel of your webhook" },
        placeholders: [],
      },
    ],
    [
      "telegram",
      { chatId: "YOUR_TELEGRAM_CHAT", text: "Ping" },
      {
        text: 'Sends the message "Ping" to your Telegram chat YOUR_TELEGRAM_CHAT.',
        effect: { kind: "sendsMessages", target: "Telegram chat YOUR_TELEGRAM_CHAT" },
        placeholders: [{ token: "YOUR_TELEGRAM_CHAT", role: "The Telegram chat id" }],
      },
    ],
    [
      "gmail",
      { to: "YOUR_CUSTOMER_EMAIL", subject: "Welcome", message: "Hi" },
      {
        text: 'Sends an email from your Gmail account to YOUR_CUSTOMER_EMAIL with the subject "Welcome" and the message "Hi".',
        effect: { kind: "sendsMessages", target: "Gmail to YOUR_CUSTOMER_EMAIL" },
        placeholders: [{ token: "YOUR_CUSTOMER_EMAIL", role: "The recipient email address" }],
      },
    ],
    [
      "googleSheets",
      { operation: "append", documentId: "YOUR_SHEET_ID", sheetName: "YOUR_SHEET_NAME", columns: [{ name: "email", value: "{{ $json.email }}" }] },
      {
        text: "Adds a row with the columns email to the sheet YOUR_SHEET_NAME in your Google spreadsheet YOUR_SHEET_ID. It uses the fields email.",
        effect: { kind: "writesData", target: "Google Sheets YOUR_SHEET_ID / YOUR_SHEET_NAME" },
        placeholders: [
          { token: "YOUR_SHEET_ID", role: "The id of your Google spreadsheet" },
          { token: "YOUR_SHEET_NAME", role: "The sheet (tab) name" },
        ],
      },
    ],
    [
      "notion",
      { databaseId: "YOUR_NOTION_DATABASE", title: "{{ $json.subject }}" },
      {
        text: 'Creates a page titled "{subject}" in your Notion database YOUR_NOTION_DATABASE. It uses the fields subject.',
        effect: { kind: "writesData", target: "Notion database YOUR_NOTION_DATABASE" },
        placeholders: [{ token: "YOUR_NOTION_DATABASE", role: "The id of your Notion database" }],
      },
    ],
    [
      "airtable",
      { baseId: "YOUR_AIRTABLE_BASE", table: "YOUR_AIRTABLE_TABLE", fields: [{ name: "name", value: "x" }, { name: "email", value: "y" }] },
      {
        text: "Creates a record with the fields name and email in the table YOUR_AIRTABLE_TABLE of your Airtable base YOUR_AIRTABLE_BASE.",
        effect: { kind: "writesData", target: "Airtable YOUR_AIRTABLE_BASE / YOUR_AIRTABLE_TABLE" },
        placeholders: [
          { token: "YOUR_AIRTABLE_BASE", role: "The id of your Airtable base" },
          { token: "YOUR_AIRTABLE_TABLE", role: "The Airtable table name" },
        ],
      },
    ],
    [
      "github",
      { owner: "YOUR_GITHUB_OWNER", repo: "YOUR_GITHUB_REPO", title: "Bug: {{ $json.title }}", body: "Details" },
      {
        text: 'Opens an issue titled "Bug: {title}" with the body "Details" in your GitHub repository YOUR_GITHUB_OWNER/YOUR_GITHUB_REPO. It uses the fields title.',
        effect: { kind: "writesData", target: "GitHub issues in YOUR_GITHUB_OWNER/YOUR_GITHUB_REPO" },
        placeholders: [
          { token: "YOUR_GITHUB_OWNER", role: "The GitHub account or organization" },
          { token: "YOUR_GITHUB_REPO", role: "The GitHub repository name" },
        ],
      },
    ],
    [
      "postgres",
      { operation: "insert", table: "orders", columns: [{ name: "id", value: "{{ $json.id }}" }, { name: "total", value: 3 }] },
      {
        text: "Inserts a row with the columns id and total into the Postgres table orders. It uses the fields id.",
        effect: { kind: "writesData", target: "Postgres table orders" },
        placeholders: [],
      },
    ],
    [
      "supabase",
      { operation: "select", table: "profiles", limit: 50 },
      {
        text: "Reads up to 50 rows from the Supabase table profiles.",
        effect: { kind: "readsData", target: "Supabase table profiles" },
        placeholders: [],
      },
    ],
  ];

  it("covers all 32 types", () => {
    expect(new Set(cases.map(([name]) => name)).size).toBe(32);
  });

  it.each(cases)("%s", (name, params, expected) => {
    expect(explain(name, params)).toEqual(expected);
  });
});

describe("variants", () => {
  it("webhook respondNode, respondToWebhook without body", () => {
    expect(explain("webhook", { path: "x", method: "GET", respond: "respondNode" }).text).toBe(
      "Starts when a service sends a GET request to this flow's webhook URL (path x). A later step sends the answer.",
    );
    expect(explain("respondToWebhook", { statusCode: 404, body: [] })).toEqual({
      text: "Answers the caller with status 404.",
      effect: { kind: "repliesToCaller", target: "Status 404" },
      placeholders: [],
    });
  });

  it("switch without fallback, set keeping fields, limit plural, removeDuplicates with fields", () => {
    expect(explain("switch", { value: "{{ $json.a }}", cases: [1], fallback: false }).text).toBe(
      'Sends each item down a path by "{a}": 1. Items that match no case stop here.',
    );
    expect(explain("set", { fields: [{ name: "a", value: 1 }, { name: "b", value: 2 }], keepOtherFields: true }).text).toBe(
      "Sets the fields a and b and keeps all other fields.",
    );
    expect(explain("limit", { maxItems: 5, keep: "first" }).text).toBe("Keeps only the first 5 items.");
    expect(explain("removeDuplicates", { fields: ["email", "user.id"] }).text).toBe("Removes items that repeat the same email and user.id.");
  });

  it("dateTime now and other formats; wait seconds and one minute", () => {
    expect(explain("dateTime", { operation: "now", as: "at" }).text).toBe("Writes the current date and time into the field at.");
    expect(explain("dateTime", { operation: "format", value: "{{ $json.d }}", format: "yyyy-MM-dd HH:mm", as: "d2" }).text).toBe(
      'Formats "{d}" as yyyy-MM-dd HH:mm into the field d2.',
    );
    expect(explain("wait", { seconds: 45 }).text).toBe("Waits 45 seconds before continuing.");
    expect(explain("wait", { seconds: 60 }).text).toBe("Waits 1 minute before continuing.");
    expect(explain("wait", { seconds: 1 }).text).toBe("Waits 1 second before continuing.");
  });

  it("googleSheets read, postgres select and supabase select read data (D-77)", () => {
    expect(explain("googleSheets", { operation: "read", documentId: "YOUR_SHEET_ID", sheetName: "YOUR_TAB" })).toEqual({
      text: "Reads the rows of the sheet YOUR_TAB in your Google spreadsheet YOUR_SHEET_ID.",
      effect: { kind: "readsData", target: "Google Sheets YOUR_SHEET_ID / YOUR_TAB" },
      placeholders: [
        { token: "YOUR_SHEET_ID", role: "The id of your Google spreadsheet" },
        { token: "YOUR_TAB", role: "The sheet (tab) name" },
      ],
    });
    expect(explain("postgres", { operation: "select", table: "orders", limit: 10 })).toEqual({
      text: "Reads up to 10 rows from the Postgres table orders.",
      effect: { kind: "readsData", target: "Postgres table orders" },
      placeholders: [],
    });
    expect(explain("supabase", { operation: "insert", table: "t", columns: [{ name: "a", value: 1 }] })).toMatchObject({
      text: "Inserts a row with the columns a into the Supabase table t.",
      effect: { kind: "writesData", target: "Supabase table t" },
    });
  });

  it("httpRequest without query or body", () => {
    expect(explain("httpRequest", { method: "GET", baseUrl: "YOUR_API_URL", path: "/health" })).toMatchObject({
      text: 'Sends a GET request to "/health" on your API (YOUR_API_URL).',
      effect: { kind: "callsExternal", target: "GET YOUR_API_URL/health" },
    });
  });

  it("a YOUR_ token inside a Text gets the text role", () => {
    expect(explain("slack", { channel: "YOUR_SLACK_CHANNEL", text: "Hi YOUR_TEAM_NAME" }).placeholders).toEqual([
      { token: "YOUR_SLACK_CHANNEL", role: "The Slack channel to post in" },
      { token: "YOUR_TEAM_NAME", role: TEXT_ROLE },
    ]);
  });
});
