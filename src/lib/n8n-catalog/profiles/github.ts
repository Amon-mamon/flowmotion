import { z } from "zod";

import { messagePreview, placeholderRoles, textPreview } from "@/lib/explain/text";
import { placeholderSchema, textSchema } from "@/lib/flowspec/values";

import { defineProfile, locator, one, unnamed } from "./types";

export const githubProfile = defineProfile({
  name: "github",
  tier: 2,
  typeVersion: 1.1,
  isTrigger: false,
  inputs: 1,
  outputs: one,
  outputLabels: unnamed,
  credential: "GitHub",
  paramsSchema: z.strictObject({
    owner: placeholderSchema,
    repo: placeholderSchema,
    title: textSchema,
    body: textSchema,
  }),
  toParameters: (params) => ({
    resource: "issue",
    operation: "create",
    owner: locator("name", params.owner),
    repository: locator("name", params.repo),
    title: params.title,
    body: params.body,
    labels: [],
    assignees: [],
  }),
  explain: (params) => ({
    text: `Opens an issue titled ${textPreview(params.title)} with the body ${messagePreview(params.body)} in your GitHub repository ${params.owner}/${params.repo}.`,
    effect: { kind: "writesData", target: `GitHub issues in ${params.owner}/${params.repo}` },
    placeholders: placeholderRoles(
      [
        { token: params.owner, role: "The GitHub account or organization" },
        { token: params.repo, role: "The GitHub repository name" },
      ],
      [params.title, params.body],
    ),
  }),
  promptReference:
    "github: creates an issue (credential: GitHub). params: { owner: Placeholder, repo: Placeholder, title: Text, body: Text }",
});
