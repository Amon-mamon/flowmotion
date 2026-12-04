import type { StepAction } from "@/schemas/test-run";

import { evaluateValue, toText, type EvalScope } from "./evaluate";
import { parsedParams, shortType } from "./model";
import type {
  AirtableParams,
  DiscordParams,
  EmailSendParams,
  GithubParams,
  GmailParams,
  HttpParams,
  NotionParams,
  Pair,
  RespondParams,
  SheetsParams,
  SlackParams,
  SqlParams,
  TelegramParams,
} from "./params";
import { REDACT_LOOKAHEAD } from "./version";
import type { FlowSpecNode } from "@/schemas/flowspec";

/**
 * What a tier-2 node or `respondToWebhook` would do (contract section 11
 * "Phase 4" P3, exact texts). Nothing is sent: the action is recorded with
 * the values of the first item. Texts are kept a little past their display
 * caps: `buildTestRun` redacts secrets first and then cuts (S4-3). Pure.
 */

export type RawAction = Omit<StepAction, "count">;

export const ACTION_TEXT_MAX = 300;
export const FIELD_NAME_MAX = 64;
export const FIELD_VALUE_MAX = 300;
const MAX_FIELDS = 20;

/** Cut to the display cap plus the redaction look-ahead (S4-3). */
const cut = (text: string, max: number): string =>
  text.length > max + REDACT_LOOKAHEAD ? text.slice(0, max + REDACT_LOOKAHEAD) : text;

/** Whether a tier-2 node reads (returns rows) rather than sends or writes. */
export function isReadNode(node: FlowSpecNode): boolean {
  const type = shortType(node.nodeType);
  if (type === "googleSheets") return parsedParams<SheetsParams>(node)?.operation === "read";
  if (type === "postgres" || type === "supabase") return parsedParams<SqlParams>(node)?.operation === "select";
  return false;
}

export function buildAction(node: FlowSpecNode, scope: EvalScope): RawAction | null {
  const text = (value: unknown): string => cut(toText(evaluateValue(value, scope).value), FIELD_VALUE_MAX);
  const field = (name: string, value: unknown) => ({ name: cut(name, FIELD_NAME_MAX), value: text(value) });
  const pairs = (list: readonly Pair[] | undefined, prefix = "") =>
    (list ?? []).map((pair) => field(`${prefix}${pair.name}`, pair.value));
  const action = (kind: StepAction["kind"], sentence: string, fields: StepAction["fields"]): RawAction => ({
    kind,
    text: cut(sentence, ACTION_TEXT_MAX),
    fields: fields.slice(0, MAX_FIELDS),
  });

  switch (shortType(node.nodeType)) {
    case "httpRequest": {
      const p = parsedParams<HttpParams>(node);
      if (p === null) return null;
      return action("call", `Would call ${p.method} ${p.baseUrl}${text(p.path)}`, [
        ...pairs(p.query, "?"),
        ...pairs(p.headers, "header "),
        ...pairs(p.jsonBody),
      ]);
    }
    case "emailSend": {
      const p = parsedParams<EmailSendParams>(node);
      if (p === null) return null;
      return action("send", `Would send an email from ${p.from} to ${p.to}`, [
        field("Subject", p.subject),
        field("Text", p.text),
      ]);
    }
    case "gmail": {
      const p = parsedParams<GmailParams>(node);
      if (p === null) return null;
      return action("send", `Would send an email to ${p.to}`, [field("Subject", p.subject), field("Message", p.message)]);
    }
    case "slack": {
      const p = parsedParams<SlackParams>(node);
      if (p === null) return null;
      return action("send", `Would post a Slack message to ${p.channel}`, [field("Text", p.text)]);
    }
    case "discord": {
      const p = parsedParams<DiscordParams>(node);
      if (p === null) return null;
      return action("send", "Would post a Discord message", [field("Text", p.text)]);
    }
    case "telegram": {
      const p = parsedParams<TelegramParams>(node);
      if (p === null) return null;
      return action("send", `Would send a Telegram message to ${p.chatId}`, [field("Text", p.text)]);
    }
    case "googleSheets": {
      const p = parsedParams<SheetsParams>(node);
      if (p === null) return null;
      if (p.operation === "read") return action("read", `Would read rows from ${p.sheetName} in ${p.documentId}`, []);
      return action("write", `Would add a row to ${p.sheetName} in ${p.documentId}`, pairs(p.columns));
    }
    case "notion": {
      const p = parsedParams<NotionParams>(node);
      if (p === null) return null;
      return action("write", `Would create a page in ${p.databaseId}`, [field("Title", p.title)]);
    }
    case "airtable": {
      const p = parsedParams<AirtableParams>(node);
      if (p === null) return null;
      return action("write", `Would create a record in ${p.table} of ${p.baseId}`, pairs(p.fields));
    }
    case "github": {
      const p = parsedParams<GithubParams>(node);
      if (p === null) return null;
      return action("write", `Would open an issue in ${p.owner}/${p.repo}`, [field("Title", p.title), field("Body", p.body)]);
    }
    case "postgres":
    case "supabase": {
      const p = parsedParams<SqlParams>(node);
      if (p === null) return null;
      if (p.operation === "select") return action("read", `Would read up to ${p.limit} rows from ${p.table}`, []);
      return action("write", `Would insert a row into ${p.table}`, pairs(p.columns));
    }
    case "respondToWebhook": {
      const p = parsedParams<RespondParams>(node);
      if (p === null) return null;
      return action(
        "reply",
        `Would answer the caller with status ${p.statusCode}`,
        p.body.map((pair) => ({ name: cut(pair.name, FIELD_NAME_MAX), value: cut(String(pair.value), FIELD_VALUE_MAX) })),
      );
    }
    default:
      return null;
  }
}
