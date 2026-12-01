import { z } from "zod";

import { messagePreview, placeholderRoles } from "@/lib/explain/text";
import { placeholderSchema, textSchema } from "@/lib/flowspec/values";

import { defineProfile, one, unnamed } from "./types";

export const telegramProfile = defineProfile({
  name: "telegram",
  tier: 2,
  typeVersion: 1.2,
  isTrigger: false,
  inputs: 1,
  outputs: one,
  outputLabels: unnamed,
  credential: "Telegram",
  paramsSchema: z.strictObject({ chatId: placeholderSchema, text: textSchema }),
  toParameters: (params) => ({
    resource: "message",
    operation: "sendMessage",
    chatId: params.chatId,
    text: params.text,
    additionalFields: {},
  }),
  explain: (params) => ({
    text: `Sends the message ${messagePreview(params.text)} to your Telegram chat ${params.chatId}.`,
    effect: { kind: "sendsMessages", target: `Telegram chat ${params.chatId}` },
    placeholders: placeholderRoles([{ token: params.chatId, role: "The Telegram chat id" }], [params.text]),
  }),
  promptReference:
    "telegram: sends a message to a chat (credential: Telegram). params: { chatId: Placeholder, text: Text }",
});
