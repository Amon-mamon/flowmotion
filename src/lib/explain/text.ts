import { parseTemplate } from "@/lib/flowspec/expression";
import type { Condition, ConditionOp } from "@/lib/flowspec/values";

/**
 * Rendering helpers for plain-language node explanations (docs/node-catalog.md
 * "Plain-language explanations", D-75). Pure, deterministic and
 * runtime-neutral: no Date, no locale APIs, nothing from src/server or next.
 * Expressions are summarized, never evaluated.
 */

export const PREVIEW_MAX = 80;
export const LIST_MAX = 5;

/** Role of a `YOUR_…` token found inside a `Text`. */
export const TEXT_PLACEHOLDER_ROLE = "A value used in the text of this step";

const PLACEHOLDER_TOKEN = /YOUR_[A-Z0-9_]{2,40}/g;

/** A summary when an expression cannot be read (never expected for a checked FlowSpec). */
const UNREADABLE = "a value";

class Reader {
  pos = 0;
  constructor(readonly source: string) {}

  spaces(): void {
    while (this.pos < this.source.length && /\s/.test(this.source.charAt(this.pos))) this.pos += 1;
  }

  take(literal: string): boolean {
    if (this.source.startsWith(literal, this.pos)) {
      this.pos += literal.length;
      return true;
    }
    return false;
  }

  /** A quoted string; returns its content. */
  quoted(): string | null {
    const quote = this.source.charAt(this.pos);
    if (quote !== '"' && quote !== "'") return null;
    const end = this.source.indexOf(quote, this.pos + 1);
    if (end === -1) return null;
    const content = this.source.slice(this.pos + 1, end);
    this.pos = end + 1;
    return content;
  }

  /** `.name`, `["key"]`, `[0]` segments, rendered as one path. */
  path(): string | null {
    let out = "";
    for (;;) {
      const char = this.source.charAt(this.pos);
      if (char === ".") {
        this.pos += 1;
        const match = /^[A-Za-z_][A-Za-z0-9_]*/.exec(this.source.slice(this.pos));
        if (match === null) return null;
        this.pos += match[0].length;
        out += out === "" ? match[0] : `.${match[0]}`;
      } else if (char === "[") {
        this.pos += 1;
        const key = this.quoted();
        if (key !== null) {
          out += out === "" ? key : `.${key}`;
        } else {
          const match = /^[0-9]+/.exec(this.source.slice(this.pos));
          if (match === null) return null;
          this.pos += match[0].length;
          out += `[${match[0]}]`;
        }
        if (!this.take("]")) return null;
      } else {
        break;
      }
    }
    return out === "" ? null : out;
  }

  /** One operand: a reference summarized, or a literal as written. */
  operand(): string | null {
    if (this.take("$json")) return this.path();
    if (this.take("$node[")) {
      const label = this.quoted();
      if (label === null || !this.take("].json")) return null;
      const path = this.path();
      return path === null ? null : `${label}: ${path}`;
    }
    const start = this.pos;
    const char = this.source.charAt(this.pos);
    if (char === '"' || char === "'") return this.quoted() === null ? null : this.source.slice(start, this.pos);
    const match = /^(?:true|false|null|-?[0-9]+(?:\.[0-9]+)?)/.exec(this.source.slice(this.pos));
    if (match === null) return null;
    this.pos += match[0].length;
    return match[0];
  }

  comparator(): string | null {
    for (const op of ["==", "!=", ">=", "<=", ">", "<"]) if (this.take(op)) return op;
    return null;
  }
}

/** Summary of the text between `{{` and `}}`: a path, `Label: path`, or `left op right`. */
export function summarizeExpression(inner: string): string {
  const reader = new Reader(inner);
  reader.spaces();
  const left = reader.operand();
  if (left === null) return UNREADABLE;
  reader.spaces();
  if (reader.pos >= inner.length) return left;
  const op = reader.comparator();
  if (op === null) return UNREADABLE;
  reader.spaces();
  const right = reader.operand();
  if (right === null) return UNREADABLE;
  reader.spaces();
  if (reader.pos !== inner.length) return UNREADABLE;
  return `${left} ${op} ${right}`;
}

/** Replaces each `{{ … }}` with `{summary}`; never leaves a `{{` behind. */
function summarizeTemplate(text: string): string {
  const parsed = parseTemplate(text);
  if (!parsed.ok) return text.replace(/\{\{/g, "{").replace(/\}\}/g, "}");
  return parsed.segments
    .map((segment) =>
      segment.kind === "literal" ? segment.text : `{${summarizeExpression(segment.text.slice(2, -2))}}`,
    )
    .join("");
}

/** Collapse whitespace, trim, cut to 80 characters with "…". */
function shorten(text: string): string {
  // Defence in depth: a preview never holds "{{" (it is never an n8n expression).
  const collapsed = text.replace(/\s+/g, " ").trim().replace(/\{\{/g, "{ {");
  return collapsed.length > PREVIEW_MAX ? `${collapsed.slice(0, PREVIEW_MAX - 1)}…` : collapsed;
}

/**
 * `T(x)`: preview of a `Text` or `Value`. Strings are summarized, collapsed,
 * cut and wrapped in straight double quotes; numbers and booleans render as
 * written.
 */
export function textPreview(value: string | number | boolean): string {
  if (typeof value !== "string") return String(value);
  return `"${shorten(summarizeTemplate(value))}"`;
}

/** `T(x)` without the surrounding quotes (effect targets). */
export function textPreviewBare(value: string | number | boolean): string {
  if (typeof value !== "string") return String(value);
  return shorten(summarizeTemplate(value));
}

/** `L(list)`: "a", "a and b", "a, b and c"; more than 5 → first 5 then " and <n> more". */
export function fieldList(items: readonly string[]): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0] ?? "";
  if (items.length > LIST_MAX) {
    return `${items.slice(0, LIST_MAX).join(", ")} and ${items.length - LIST_MAX} more`;
  }
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1] ?? ""}`;
}

const OP_WORDS: Readonly<Record<ConditionOp, string>> = {
  equals: "is",
  notEquals: "is not",
  contains: "contains",
  notContains: "does not contain",
  gt: "is greater than",
  gte: "is at least",
  lt: "is less than",
  lte: "is at most",
  exists: "exists",
  notExists: "does not exist",
  isTrue: "is true",
  isFalse: "is false",
};

/** One condition: `T(left) <op words>` plus ` T(right)` when there is one. */
export function describeCondition(condition: Condition): string {
  const left = textPreview(condition.left);
  const words = OP_WORDS[condition.op];
  return condition.right === undefined ? `${left} ${words}` : `${left} ${words} ${textPreview(condition.right)}`;
}

/** Several conditions joined with " and " / " or ". */
export function describeConditions(conditions: readonly Condition[], combine: "and" | "or"): string {
  return conditions.map(describeCondition).join(combine === "and" ? " and " : " or ");
}

/** Distinct `YOUR_…` tokens inside the given texts, in order of first appearance. */
export function textPlaceholders(
  values: readonly (string | number | boolean | undefined)[],
): { token: string; role: string }[] {
  const seen = new Set<string>();
  const out: { token: string; role: string }[] = [];
  for (const value of values) {
    if (typeof value !== "string") continue;
    for (const match of value.matchAll(PLACEHOLDER_TOKEN)) {
      if (seen.has(match[0])) continue;
      seen.add(match[0]);
      out.push({ token: match[0], role: TEXT_PLACEHOLDER_ROLE });
    }
  }
  return out;
}

/**
 * A node's placeholder roles: the named placeholder fields first (in the
 * given order), then any other `YOUR_…` token inside its texts. One entry per
 * token.
 */
export function placeholderRoles(
  fields: readonly { token: string; role: string }[],
  texts: readonly (string | number | boolean | undefined)[] = [],
): { token: string; role: string }[] {
  const out: { token: string; role: string }[] = [];
  const seen = new Set<string>();
  for (const entry of [...fields, ...textPlaceholders(texts)]) {
    if (seen.has(entry.token)) continue;
    seen.add(entry.token);
    out.push({ token: entry.token, role: entry.role });
  }
  return out;
}
