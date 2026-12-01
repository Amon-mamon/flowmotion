import { z } from "zod";

import { capText, joinList, LIST_ITEM_MAX } from "@/lib/explain/text";
import { fieldPathSchema } from "@/lib/flowspec/values";

import { defineProfile, one, plain, unnamed } from "./types";

export const sortProfile = defineProfile({
  name: "sort",
  tier: 1,
  typeVersion: 1,
  isTrigger: false,
  inputs: 1,
  outputs: one,
  outputLabels: unnamed,
  credential: null,
  paramsSchema: z.strictObject({
    by: z
      .array(z.strictObject({ field: fieldPathSchema, order: z.enum(["asc", "desc"]) }))
      .min(1)
      .max(3),
  }),
  toParameters: (params) => ({
    type: "simple",
    sortFieldsUi: {
      sortField: params.by.map((item) => ({
        fieldName: item.field,
        order: item.order === "asc" ? "ascending" : "descending",
      })),
    },
    options: {},
  }),
  explain: (params) =>
    plain(
      `Sorts the items by ${joinList(params.by.map((item) => `${capText(item.field, LIST_ITEM_MAX)} (${item.order === "asc" ? "ascending" : "descending"})`))}.`,
    ),
  promptReference: 'sort: sorts items. params: { by: { field: FieldPath, order: "asc" | "desc" }[1..3] }',
});
