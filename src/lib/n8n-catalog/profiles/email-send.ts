import { z } from "zod";

import { messagePreview, placeholderRoles, textPreview } from "@/lib/explain/text";
import { placeholderSchema, textSchema } from "@/lib/flowspec/values";

import { defineProfile, one, unnamed } from "./types";

export const emailSendProfile = defineProfile({
  name: "emailSend",
  tier: 2,
  typeVersion: 2.1,
  isTrigger: false,
  inputs: 1,
  outputs: one,
  outputLabels: unnamed,
  credential: "SMTP",
  paramsSchema: z.strictObject({
    from: placeholderSchema,
    to: placeholderSchema,
    subject: textSchema,
    text: textSchema,
  }),
  toParameters: (params) => ({
    operation: "send",
    fromEmail: params.from,
    toEmail: params.to,
    subject: params.subject,
    emailFormat: "text",
    text: params.text,
    options: {},
  }),
  explain: (params) => ({
    text: `Sends an email from ${params.from} to ${params.to} with the subject ${textPreview(params.subject)} and the text ${messagePreview(params.text)}.`,
    effect: { kind: "sendsMessages", target: `Email to ${params.to}` },
    placeholders: placeholderRoles(
      [
        { token: params.from, role: "The sender email address" },
        { token: params.to, role: "The recipient email address" },
      ],
      [params.subject, params.text],
    ),
  }),
  promptReference:
    "emailSend: sends an email over SMTP (credential: SMTP). params: { from: Placeholder, to: Placeholder, subject: Text, text: Text }",
});
