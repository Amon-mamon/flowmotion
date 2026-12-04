import { parseTemplate } from "@/lib/flowspec/expression";
import type { JsonValue } from "@/schemas/flow";

/**
 * Safe evaluator for the section 7 expression subset (docs/testing.md
 * "Simulator engine", D-102). Texts are first checked by the shared linear
 * parser (`parseTemplate`); each `{{ … }}` is then turned into a tiny syntax
 * tree here and walked. Nothing is executed: no dynamic code, no data-built
 * patterns. Paths read own properties only. Pure and runtime-neutral.
 */

export type PathSegment = string | number;

export interface Ref {
  /** `$node["<label>"]` label, or null for `$json`. */
  node: string | null;
  path: PathSegment[];
  /** The reference as written, e.g. `$json.start_date`. */
  text: string;
}

export type Literal = string | number | boolean | null;
export type Operand = { kind: "ref"; ref: Ref } | { kind: "literal"; value: Literal };
export type Comparator = "==" | "!=" | ">" | ">=" | "<" | "<=";
export interface Expression {
  left: Operand;
  cmp: Comparator | null;
  right: Operand | null;
}

export type TemplatePart = { kind: "literal"; text: string } | { kind: "expression"; expression: Expression };
export interface Template {
  parts: TemplatePart[];
  refs: Ref[];
}

/** The value read for a reference: `undefined` when missing. */
export type Resolved = JsonValue | undefined;

class Cursor {
  pos = 0;
  constructor(readonly source: string) {}
  peek(): string {
    return this.source.charAt(this.pos);
  }
  spaces(): void {
    while (this.peek() === " " || this.peek() === "\n") this.pos += 1;
  }
  take(literal: string): boolean {
    if (this.source.startsWith(literal, this.pos)) {
      this.pos += literal.length;
      return true;
    }
    return false;
  }
  quoted(): string {
    const quote = this.peek();
    const end = this.source.indexOf(quote, this.pos + 1);
    const value = this.source.slice(this.pos + 1, end);
    this.pos = end + 1;
    return value;
  }
  while(test: (char: string) => boolean): string {
    const start = this.pos;
    while (this.pos < this.source.length && test(this.peek())) this.pos += 1;
    return this.source.slice(start, this.pos);
  }
}

const isWordChar = (char: string): boolean => /^[A-Za-z0-9_]$/.test(char);
const isDigitChar = (char: string): boolean => char >= "0" && char <= "9";

function readPath(cursor: Cursor): PathSegment[] {
  const path: PathSegment[] = [];
  for (;;) {
    if (cursor.take(".")) {
      path.push(cursor.while(isWordChar));
    } else if (cursor.peek() === "[") {
      cursor.pos += 1;
      const next = cursor.peek();
      if (next === '"' || next === "'") path.push(cursor.quoted());
      else path.push(Number(cursor.while(isDigitChar)));
      cursor.take("]");
    } else {
      return path;
    }
  }
}

function readOperand(cursor: Cursor): Operand {
  const start = cursor.pos;
  if (cursor.take("$json")) {
    const path = readPath(cursor);
    return { kind: "ref", ref: { node: null, path, text: cursor.source.slice(start, cursor.pos) } };
  }
  if (cursor.take("$node[")) {
    const label = cursor.quoted();
    cursor.take("].json");
    const path = readPath(cursor);
    return { kind: "ref", ref: { node: label, path, text: cursor.source.slice(start, cursor.pos) } };
  }
  const char = cursor.peek();
  if (char === '"' || char === "'") return { kind: "literal", value: cursor.quoted() };
  if (cursor.take("true")) return { kind: "literal", value: true };
  if (cursor.take("false")) return { kind: "literal", value: false };
  if (cursor.take("null")) return { kind: "literal", value: null };
  const number = cursor.while((c) => c === "-" || c === "." || isDigitChar(c));
  return { kind: "literal", value: Number(number) };
}

const COMPARATORS: readonly Comparator[] = ["==", "!=", ">=", "<=", ">", "<"];

/** Parses the inside of one `{{ … }}` that `parseTemplate` already accepted. */
function readExpression(inner: string): Expression {
  const cursor = new Cursor(inner);
  cursor.spaces();
  const left = readOperand(cursor);
  cursor.spaces();
  const cmp = COMPARATORS.find((candidate) => cursor.take(candidate)) ?? null;
  if (cmp === null) return { left, cmp: null, right: null };
  cursor.spaces();
  return { left, cmp, right: readOperand(cursor) };
}

const templateCache = new Map<string, Template | null>();
const CACHE_LIMIT = 2000;

/**
 * The syntax tree of a FlowSpec text, or null when it is not a valid text of
 * the subset (a checked FlowSpec never has one).
 */
export function parseText(text: string): Template | null {
  const cached = templateCache.get(text);
  if (cached !== undefined) return cached;
  const parsed = parseTemplate(text);
  let result: Template | null = null;
  if (parsed.ok) {
    const parts: TemplatePart[] = [];
    const refs: Ref[] = [];
    for (const segment of parsed.segments) {
      if (segment.kind === "literal") {
        parts.push({ kind: "literal", text: segment.text });
        continue;
      }
      const expression = readExpression(segment.text.slice(2, -2));
      parts.push({ kind: "expression", expression });
      for (const operand of [expression.left, expression.right]) {
        if (operand?.kind === "ref") refs.push(operand.ref);
      }
    }
    result = { parts, refs };
  }
  if (templateCache.size >= CACHE_LIMIT) templateCache.clear();
  templateCache.set(text, result);
  return result;
}

/** References in a FlowSpec value (none for numbers, booleans, or literal text). */
export function refsOf(value: unknown): Ref[] {
  if (typeof value !== "string" || !value.includes("{{")) return [];
  return parseText(value)?.refs ?? [];
}

/** The single reference when `value` is exactly one `{{ <ref> }}`, else null. */
export function singleRef(value: unknown): Ref | null {
  if (typeof value !== "string") return null;
  const template = parseText(value);
  if (template === null || template.parts.length !== 1) return null;
  const part = template.parts[0];
  if (part?.kind !== "expression" || part.expression.cmp !== null) return null;
  return part.expression.left.kind === "ref" ? part.expression.left.ref : null;
}

/** Reads `path` from `root`, own properties only; a missing segment gives `undefined`. */
export function readPathValue(root: Resolved, path: readonly PathSegment[]): Resolved {
  let current: Resolved = root;
  for (const segment of path) {
    if (current === null || current === undefined || typeof current !== "object") return undefined;
    if (Array.isArray(current)) {
      if (typeof segment !== "number" || segment >= current.length) return undefined;
      current = current[segment];
      continue;
    }
    const key = String(segment);
    if (!Object.hasOwn(current, key)) return undefined;
    current = current[key];
  }
  return current;
}

/** How expression results are joined into text: `undefined` / `null` → "", objects and lists → JSON. */
export function toText(value: Resolved): string {
  if (value === undefined || value === null) return "";
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

const NUMERIC_TEXT = /^\s*-?(?:\d+(?:\.\d+)?|\.\d+)\s*$/;

/** A number, or numeric text converted; otherwise null. */
export function asNumber(value: Resolved): number | null {
  if (typeof value === "number") return value;
  if (typeof value === "string" && NUMERIC_TEXT.test(value)) return Number(value);
  return null;
}

/** Comparison rules of the subset (docs/testing.md "Evaluator"). */
export function compareValues(left: Resolved, cmp: Comparator, right: Resolved): boolean {
  if (cmp === "==" || cmp === "!=") {
    let equal: boolean;
    if ((left === null || left === undefined) && (right === null || right === undefined)) equal = true;
    else if (typeof left === typeof right && (typeof left !== "object" || left === null)) equal = left === right;
    else if (
      (typeof left === "number" && typeof right === "string") ||
      (typeof left === "string" && typeof right === "number")
    ) {
      const a = asNumber(left);
      const b = asNumber(right);
      equal = a !== null && b !== null && a === b;
    } else equal = false;
    return cmp === "==" ? equal : !equal;
  }
  const bothNumbers = typeof left === "number" && typeof right === "number";
  const bothTexts = typeof left === "string" && typeof right === "string";
  if (!bothNumbers && !bothTexts) return false;
  const a = left as number | string;
  const b = right as number | string;
  if (cmp === ">") return a > b;
  if (cmp === ">=") return a >= b;
  if (cmp === "<") return a < b;
  return a <= b;
}

export interface EvalScope {
  /** The current item's json. */
  json: Resolved;
  /** Output json of a node by label for this item, or `undefined` when that node has not run. */
  node: (label: string) => Resolved;
}

export interface Evaluated {
  value: Resolved;
  /** References that resolved to `undefined`. */
  missing: Ref[];
}

function resolveRef(ref: Ref, scope: EvalScope): Resolved {
  const root = ref.node === null ? scope.json : scope.node(ref.node);
  if (root === undefined) return undefined;
  return readPathValue(root, ref.path);
}

function operandValue(operand: Operand, scope: EvalScope, missing: Ref[]): Resolved {
  if (operand.kind === "literal") return operand.value;
  const value = resolveRef(operand.ref, scope);
  if (value === undefined) missing.push(operand.ref);
  return value;
}

function evaluateExpression(expression: Expression, scope: EvalScope, missing: Ref[]): Resolved {
  const left = operandValue(expression.left, scope, missing);
  if (expression.cmp === null || expression.right === null) return left;
  const right = operandValue(expression.right, scope, missing);
  return compareValues(left, expression.cmp, right);
}

/**
 * Evaluates a FlowSpec value. Numbers and booleans are themselves; a text that
 * is exactly one `{{ … }}` gives the raw value; any other text joins its
 * parts as text.
 */
export function evaluateValue(value: unknown, scope: EvalScope): Evaluated {
  const missing: Ref[] = [];
  if (typeof value !== "string") return { value: value as Resolved, missing };
  if (!value.includes("{{")) return { value, missing };
  const template = parseText(value);
  if (template === null) return { value, missing };
  const only = template.parts.length === 1 ? template.parts[0] : undefined;
  if (only?.kind === "expression") return { value: evaluateExpression(only.expression, scope, missing), missing };
  let out = "";
  for (const part of template.parts) {
    out += part.kind === "literal" ? part.text : toText(evaluateExpression(part.expression, scope, missing));
  }
  return { value: out, missing };
}
