import { checkFlowSpec, type FlowSpecPlatformLimits } from "@/lib/flowspec/check";
import { FEEDBACK_MAX_NODE_POSITION, GENERATE_MAX_FEEDBACK, type FeedbackEntry } from "@/lib/jobs/types";
import { flowSpecDraftSchema, type FlowSpec } from "@/schemas/flowspec";

/**
 * Model output parsing for the generation `ai` step (contract section 4,
 * D-59). Model text is untrusted: it is length-capped before anything scans
 * it, the first JSON object is cut out by a linear brace scan, then Zod, the
 * `sourceFiles` filter, and `checkFlowSpec`. Failures carry our rule ids and
 * node positions only (never model text, not even node keys). Nothing here logs.
 */

/** 256 KB: longer response text is refused before any JSON scan or `JSON.parse` (feedback F12). */
export const MAX_RESPONSE_CHARS = 262_144;

export type ParseFlowSpecResult =
  | { ok: true; spec: FlowSpec }
  | { ok: false; reason: "empty_content" | "invalid_output"; feedback: FeedbackEntry[] };

const fail = (
  reason: "empty_content" | "invalid_output",
  feedback: FeedbackEntry[],
): ParseFlowSpecResult => ({ ok: false, reason, feedback: dedupeFeedback(feedback) });

/** Deduplicated, at most 20 entries, order kept. */
export function dedupeFeedback(entries: readonly FeedbackEntry[]): FeedbackEntry[] {
  const seen = new Set<string>();
  const out: FeedbackEntry[] = [];
  for (const entry of entries) {
    const id = `${entry.rule}:${entry.node ?? ""}`;
    if (seen.has(id)) continue;
    seen.add(id);
    out.push(entry);
    if (out.length >= GENERATE_MAX_FEEDBACK) break;
  }
  return out;
}

/**
 * The first balanced `{ … }` starting at `from`, string- and escape-aware.
 * Linear in the text length. Null when the braces never balance.
 */
function balancedObjectAt(text: string, from: number): string | null {
  let depth = 0;
  let inString = false;
  let escaped = false;
  for (let i = from; i < text.length; i += 1) {
    const char = text[i];
    if (inString) {
      if (escaped) escaped = false;
      else if (char === "\\") escaped = true;
      else if (char === '"') inString = false;
      continue;
    }
    if (char === '"') inString = true;
    else if (char === "{") depth += 1;
    else if (char === "}") {
      depth -= 1;
      if (depth === 0) return text.slice(from, i + 1);
    }
  }
  return null;
}

/** The first JSON object in the text (code fences tolerated), or null. */
export function extractFirstJsonObject(text: string): Record<string, unknown> | null {
  const first = objectFrom(text);
  if (first !== null) return first;
  // Prose with a stray brace before a fenced answer: try the first fence's content.
  const fenced = /```(?:json)?[ \t]*\n([\s\S]*?)```/i.exec(text);
  return fenced?.[1] === undefined ? null : objectFrom(fenced[1]);
}

function objectFrom(text: string): Record<string, unknown> | null {
  const start = text.indexOf("{");
  if (start === -1) return null;
  const candidate = balancedObjectAt(text, start);
  if (candidate === null) return null;
  let parsed: unknown;
  try {
    parsed = JSON.parse(candidate);
  } catch {
    return null;
  }
  if (parsed === null || typeof parsed !== "object" || Array.isArray(parsed)) return null;
  return parsed as Record<string, unknown>;
}

/** Removes `sourceFiles` entries not in the allowed set (raw draft, before Zod). */
function filterSourceFiles(raw: Record<string, unknown>, allowed: ReadonlySet<string>): Record<string, unknown> {
  const nodes = raw.nodes;
  if (!Array.isArray(nodes)) return raw;
  return {
    ...raw,
    nodes: nodes.map((node: unknown) => {
      if (node === null || typeof node !== "object" || Array.isArray(node)) return node;
      const record = node as Record<string, unknown>;
      if (!Object.hasOwn(record, "sourceFiles") || !Array.isArray(record.sourceFiles)) return record;
      const kept = [
        ...new Set(record.sourceFiles.filter((path): path is string => typeof path === "string" && allowed.has(path))),
      ];
      return { ...record, sourceFiles: kept };
    }),
  };
}

/** A feedback entry naming the node at 0-based `index` by its 1-based position (S3b-3). */
export function feedbackAt(rule: FeedbackEntry["rule"], index: number | undefined): FeedbackEntry {
  if (index === undefined || !Number.isInteger(index) || index < 0 || index >= FEEDBACK_MAX_NODE_POSITION) {
    return { rule };
  }
  return { rule, node: index + 1 };
}

/** The 0-based node index when the Zod issue points into `nodes[i]`. */
function issueNodeIndex(path: readonly PropertyKey[]): number | undefined {
  return path[0] === "nodes" && typeof path[1] === "number" ? path[1] : undefined;
}

/** The 0-based index of the first node with this key (check errors name keys; feedback names positions). */
function indexOfKey(nodes: readonly { key: string }[], key: string | undefined): number | undefined {
  if (key === undefined) return undefined;
  const index = nodes.findIndex((node) => node.key === key);
  return index === -1 ? undefined : index;
}

/**
 * Parses model text into a checked FlowSpec. Order (D-59): length cap first
 * (no scan, no `JSON.parse` on over-long text), empty check, first JSON
 * object, `tests` dropped (Phase 4), sourceFiles filter, Zod, then `checkFlowSpec`.
 */
export function parseFlowSpecDraft(
  text: string,
  allowedSourceFiles: readonly string[],
  /** Required (R5a-6): the flow's platform; never defaults to n8n. */
  platform: FlowSpecPlatformLimits,
): ParseFlowSpecResult {
  if (text.length > MAX_RESPONSE_CHARS) return fail("invalid_output", [{ rule: "F12" }]);
  if (text.trim() === "") return fail("empty_content", [{ rule: "EMPTY" }]);

  const raw = extractFirstJsonObject(text);
  if (raw === null) return fail("invalid_output", [{ rule: "NO_JSON" }]);

  // Phase 4 (G2, D-102): the model writes no tests; an own "tests" key is
  // dropped before Zod (never failed, nothing of it stored).
  if (Object.hasOwn(raw, "tests")) delete raw.tests;
  const candidate = filterSourceFiles(raw, new Set(allowedSourceFiles));
  const parsed = flowSpecDraftSchema.safeParse(candidate);
  if (!parsed.success) {
    const entries: FeedbackEntry[] = parsed.error.issues.map((issue) => feedbackAt("SCHEMA", issueNodeIndex(issue.path)));
    return fail("invalid_output", entries.length > 0 ? entries : [{ rule: "SCHEMA" }]);
  }

  const checked = checkFlowSpec(parsed.data, platform);
  if (!checked.ok) {
    return fail(
      "invalid_output",
      checked.errors.map((error) => feedbackAt(error.rule, indexOfKey(parsed.data.nodes, error.nodeKey))),
    );
  }
  return { ok: true, spec: checked.spec };
}
