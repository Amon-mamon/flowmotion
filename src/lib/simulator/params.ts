import type { Condition, Value } from "@/lib/flowspec/values";

/**
 * Parsed params of the node profiles the simulator reads (shapes from
 * src/lib/n8n-catalog/profiles; always obtained through the profile's own
 * schema, see `parsedParams`).
 */

export interface Pair {
  name: string;
  value: Value;
}
export interface ConditionsParams {
  conditions: Condition[];
  combine: "and" | "or";
}
export interface SwitchParams {
  value: Value;
  cases: (string | number)[];
  fallback: boolean;
}
export interface SetParams {
  fields: Pair[];
  keepOtherFields: boolean;
}
export interface SplitInBatchesParams {
  batchSize: number;
}
export interface SplitOutParams {
  field: string;
}
export interface AggregateParams {
  as: string;
}
export interface SortParams {
  by: { field: string; order: "asc" | "desc" }[];
}
export interface LimitParams {
  maxItems: number;
  keep: "first" | "last";
}
export interface RemoveDuplicatesParams {
  fields: string[];
}
export interface RenameKeysParams {
  keys: { from: string; to: string }[];
}
export type DateTimeParams =
  | { operation: "now"; as: string }
  | { operation: "format"; value: Value; format: "yyyy-MM-dd" | "yyyy-MM-dd HH:mm" | "iso"; as: string };
export interface RespondParams {
  statusCode: number;
  body: { name: string; value: string | number | boolean }[];
}
export interface WebhookParams {
  path: string;
  method: string;
  respond: "immediately" | "respondNode";
}
export interface HttpParams {
  method: string;
  baseUrl: string;
  path: string;
  query?: Pair[];
  headers?: Pair[];
  jsonBody?: Pair[];
}
export interface EmailSendParams {
  from: string;
  to: string;
  subject: Value;
  text: Value;
}
export interface GmailParams {
  to: string;
  subject: Value;
  message: Value;
}
export interface SlackParams {
  channel: string;
  text: Value;
}
export interface DiscordParams {
  text: Value;
}
export interface TelegramParams {
  chatId: string;
  text: Value;
}
export type SheetsParams =
  | { operation: "append"; documentId: string; sheetName: string; columns: Pair[] }
  | { operation: "read"; documentId: string; sheetName: string };
export interface NotionParams {
  databaseId: string;
  title: Value;
}
export interface AirtableParams {
  baseId: string;
  table: string;
  fields: Pair[];
}
export interface GithubParams {
  owner: string;
  repo: string;
  title: Value;
  body: Value;
}
export type SqlParams =
  | { operation: "insert"; table: string; columns: Pair[] }
  | { operation: "select"; table: string; limit: number };
