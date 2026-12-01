import { z } from "zod";

import { messagePreview, placeholderRoles } from "@/lib/explain/text";
import { textSchema } from "@/lib/flowspec/values";

import { defineProfile, one, unnamed } from "./types";

export const discordProfile = defineProfile({
  name: "discord",
  tier: 2,
  typeVersion: 2,
  isTrigger: false,
  inputs: 1,
  outputs: one,
  outputLabels: unnamed,
  credential: "Discord",
  paramsSchema: z.strictObject({ text: textSchema }),
  toParameters: (params) => ({
    authentication: "webhook",
    operation: "sendLegacy",
    content: params.text,
    options: {},
  }),
  explain: (params) => ({
    text: `Posts the message ${messagePreview(params.text)} to the channel of your Discord webhook.`,
    effect: { kind: "sendsMessages", target: "Discord channel of your webhook" },
    placeholders: placeholderRoles([], [params.text]),
  }),
  promptReference:
    "discord: posts a message through the Discord webhook credential (credential: Discord). params: { text: Text }",
});
