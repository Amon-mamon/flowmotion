import { z } from "zod";

import { messagePreview, placeholderRoles } from "@/lib/explain/text";
import { placeholderSchema, textSchema } from "@/lib/flowspec/values";

import { defineProfile, locator, one, unnamed } from "./types";

export const slackProfile = defineProfile({
  name: "slack",
  tier: 2,
  typeVersion: 2.7,
  isTrigger: false,
  inputs: 1,
  outputs: one,
  outputLabels: unnamed,
  credential: "Slack",
  paramsSchema: z.strictObject({ channel: placeholderSchema, text: textSchema }),
  toParameters: (params) => ({
    resource: "message",
    operation: "post",
    select: "channel",
    channelId: locator("id", params.channel),
    messageType: "text",
    text: params.text,
    otherOptions: {},
  }),
  explain: (params) => ({
    text: `Posts the message ${messagePreview(params.text)} to your Slack channel ${params.channel}.`,
    effect: { kind: "sendsMessages", target: `Slack channel ${params.channel}` },
    placeholders: placeholderRoles([{ token: params.channel, role: "The Slack channel to post in" }], [params.text]),
  }),
  promptReference:
    "slack: posts a message to a channel (credential: Slack). params: { channel: Placeholder, text: Text }",
});
