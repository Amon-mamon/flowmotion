import { parseTemplate } from "@/lib/flowspec/expression";
import type { Condition, ConditionOp } from "@/lib/flowspec/values";

/**
 * Rendering helpers for plain-language node explanations (docs/node-catalog.md
 * "Plain-language explanations", D-75). Pure, deterministic and
 * runtime-neutral: no Date, no locale APIs, nothing from src/server or next.
 * Expressions are summarized, never evaluated.
 */

export const PREVIEW_MAX = 80;
/** Message preview length of `TM(x)` (D-81). */
export const MESSAGE_PREVIEW_MAX = 300;
export const LIST_MAX = 5;
/** List length of `LF(refs)` (D-81). */
export const REF_LIST_MAX = 10;
/** Each listed name, path or reference is shortened to this length (D-78). */
export const LIST_ITEM_MAX = 60;

/**
 * `capText(s, n)` (D-78): `s` when it has at most n UTF-16 units; else the
 * first n − 1 units, minus a final unpaired high surrogate, plus "…". The
 * result never exceeds n units and never ends in a lone surrogate.
 */
export function capText(s: string, n: number): string {
  if (s.length <= n) return s;
  let cut = s.slice(0, Math.max(0, n - 1));
  const last = cut.charCodeAt(cut.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) cut = cut.slice(0, -1);
  return `${cut}…`;
}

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

  /** One operand, and whether it is a reference (`$json…` or `$node[…]…`). */
  refOperand(): { text: string; isRef: boolean } | null {
    const isRef = this.source.startsWith("$json", this.pos) || this.source.startsWith("$node[", this.pos);
    const text = this.operand();
    return text === null ? null : { text, isRef };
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

/** The references inside one expression (both sides of a comparison count). */
function expressionRefs(inner: string): string[] {
  const reader = new Reader(inner);
  const out: string[] = [];
  reader.spaces();
  const left = reader.refOperand();
  if (left === null) return out;
  if (left.isRef) out.push(left.text);
  reader.spaces();
  if (reader.pos >= inner.length || reader.comparator() === null) return out;
  reader.spaces();
  const right = reader.refOperand();
  if (right !== null && right.isRef) out.push(right.text);
  return out;
}

function collectStrings(value: unknown, out: string[]): void {
  if (typeof value === "string") {
    out.push(value);
  } else if (Array.isArray(value)) {
    for (const item of value) collectStrings(item, out);
  } else if (value !== null && typeof value === "object") {
    for (const item of Object.values(value)) collectStrings(item, out);
  }
}

/**
 * `refs(node)` (D-81): every distinct reference inside a `{{ … }}` in any
 * string of the node's params (params in key order, arrays in order), from
 * the full text, never a preview; in first-appearance order.
 */
export function paramRefs(params: unknown): string[] {
  const strings: string[] = [];
  collectStrings(params, strings);
  const seen = new Set<string>();
  const out: string[] = [];
  for (const text of strings) {
    if (!text.includes("{{")) continue;
    const parsed = parseTemplate(text);
    if (!parsed.ok) continue;
    for (const segment of parsed.segments) {
      if (segment.kind !== "expression") continue;
      for (const ref of expressionRefs(segment.text.slice(2, -2))) {
        if (seen.has(ref)) continue;
        seen.add(ref);
        out.push(ref);
      }
    }
  }
  return out;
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

/** Collapse whitespace, trim, cut to `max` characters with "…". */
function shorten(text: string, max: number = PREVIEW_MAX): string {
  // Defence in depth: a preview never holds "{{" (it is never an n8n expression).
  const collapsed = text.replace(/\s+/g, " ").trim().replace(/\{\{/g, "{ {");
  return capText(collapsed, max);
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

/** `TM(x)` (D-81): as `T(x)` but cut at 300 characters. For message, email and issue bodies. */
export function messagePreview(value: string | number | boolean): string {
  if (typeof value !== "string") return String(value);
  return `"${shorten(summarizeTemplate(value), MESSAGE_PREVIEW_MAX)}"`;
}

/** `T(x)` without the surrounding quotes (effect targets). */
export function textPreviewBare(value: string | number | boolean): string {
  if (typeof value !== "string") return String(value);
  return shorten(summarizeTemplate(value));
}

/** Joins items with ", " and " and " before the last; more than `max` → the first `max`, then " and <n> more". */
export function joinList(items: readonly string[], max: number = LIST_MAX): string {
  if (items.length === 0) return "";
  if (items.length === 1) return items[0] ?? "";
  if (items.length > max) {
    return `${items.slice(0, max).join(", ")} and ${items.length - max} more`;
  }
  return `${items.slice(0, -1).join(", ")} and ${items[items.length - 1] ?? ""}`;
}

/**
 * `L(list)`: "a", "a and b", "a, b and c"; more than 5 → first 5 then
 * " and <n> more". Each name or path longer than 60 is shortened (D-78).
 */
export function fieldList(items: readonly string[]): string {
  return joinList(items.map((item) => capText(item, LIST_ITEM_MAX)));
}

/** `LF(refs)` (D-81): like `L` but up to 10, then " and <n> more"; each item shortened to 60. */
export function refList(items: readonly string[]): string {
  return joinList(
    items.map((item) => capText(item, LIST_ITEM_MAX)),
    REF_LIST_MAX,
  );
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
