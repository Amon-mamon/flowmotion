import { z } from "zod";

import { fieldList, placeholderRoles } from "@/lib/explain/text";
import { identSchema, valueSchema } from "@/lib/flowspec/values";

import type { NodeExplanation } from "./types";

/** Shared by `postgres` and `supabase`: identifiers only, never raw SQL. */
export const sqlParamsSchema = z.discriminatedUnion("operation", [
  z.strictObject({
    operation: z.literal("insert"),
    table: identSchema,
    columns: z
      .array(z.strictObject({ name: identSchema, value: valueSchema }))
      .min(1)
      .max(20)
      .refine((columns) => new Set(columns.map((column) => column.name)).size === columns.length, {
        message: "Duplicate column",
      }),
  }),
  z.strictObject({
    operation: z.literal("select"),
    table: identSchema,
    limit: z.number().int().min(1).max(100),
  }),
]);
export type SqlParams = z.infer<typeof sqlParamsSchema>;

export const SQL_REFERENCE =
  'params: { operation: "insert", table: Ident, columns: { name: Ident, value: Value }[1..20] } or { operation: "select", table: Ident, limit: integer 1..100 }. Never raw SQL.';

/** Shared `explain` of `postgres` and `supabase` (docs/node-catalog.md, D-75). */
export function explainSql(params: SqlParams, product: "Postgres" | "Supabase"): NodeExplanation {
  if (params.operation === "select") {
    return {
      text: `Reads up to ${params.limit} rows from the ${product} table ${params.table}.`,
      effect: { kind: "readsData", target: `${product} table ${params.table}` },
      placeholders: [],
    };
  }
  return {
    text: `Inserts a row with the columns ${fieldList(params.columns.map((column) => column.name))} into the ${product} table ${params.table}.`,
    effect: { kind: "writesData", target: `${product} table ${params.table}` },
    placeholders: placeholderRoles([], params.columns.map((column) => column.value)),
  };
}
