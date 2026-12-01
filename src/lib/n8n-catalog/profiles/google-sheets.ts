import { z } from "zod";

import { fieldList, placeholderRoles } from "@/lib/explain/text";
import { pairSchema, placeholderSchema, uniqueNames } from "@/lib/flowspec/values";

import { defineBelowColumns } from "./mapping";
import { defineProfile, locator, one, unnamed } from "./types";

const paramsSchema = z.discriminatedUnion("operation", [
  z.strictObject({
    operation: z.literal("append"),
    documentId: placeholderSchema,
    sheetName: placeholderSchema,
    columns: z.array(pairSchema).min(1).max(20).refine(uniqueNames, { message: "Duplicate column" }),
  }),
  z.strictObject({
    operation: z.literal("read"),
    documentId: placeholderSchema,
    sheetName: placeholderSchema,
  }),
]);

export const googleSheetsProfile = defineProfile({
  name: "googleSheets",
  tier: 2,
  typeVersion: 4.7,
  isTrigger: false,
  inputs: 1,
  outputs: one,
  outputLabels: unnamed,
  credential: "Google",
  paramsSchema,
  toParameters: (params) => {
    const base = {
      resource: "sheet",
      operation: params.operation,
      documentId: locator("id", params.documentId),
      sheetName: locator("name", params.sheetName),
    };
    if (params.operation === "append") {
      return { ...base, columns: defineBelowColumns(params.columns), options: {} };
    }
    return { ...base, options: {} };
  },
  explain: (params) => {
    const fields = [
      { token: params.documentId, role: "The id of your Google spreadsheet" },
      { token: params.sheetName, role: "The sheet (tab) name" },
    ];
    if (params.operation === "read") {
      return {
        text: `Reads the rows of the sheet ${params.sheetName} in your Google spreadsheet ${params.documentId}.`,
        effect: { kind: "readsData", target: `Google Sheets ${params.documentId} / ${params.sheetName}` },
        placeholders: placeholderRoles(fields),
      };
    }
    return {
      text: `Adds a row with the columns ${fieldList(params.columns.map((pair) => pair.name))} to the sheet ${params.sheetName} in your Google spreadsheet ${params.documentId}.`,
      effect: { kind: "writesData", target: `Google Sheets ${params.documentId} / ${params.sheetName}` },
      placeholders: placeholderRoles(fields, params.columns.map((pair) => pair.value)),
    };
  },
  promptReference:
    'googleSheets: appends a row or reads rows (credential: Google). params: { operation: "append", documentId: Placeholder, sheetName: Placeholder, columns: Pair[1..20] } or { operation: "read", documentId: Placeholder, sheetName: Placeholder }',
});
