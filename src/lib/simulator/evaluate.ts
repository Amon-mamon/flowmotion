import { parseTemplate, type ExpressionComparator, type ExpressionOperand } from "@/lib/flowspec/expression";
import type { JsonValue } from "@/schemas/flow";

import { MAX_EXPRESSION_TEXT, SimulationLimitError } from "./version";

/**
 * Safe evaluator for the section 7 expression subset (docs/testing.md
 * "Simulator engine", D-102). Texts are parsed by the shared linear parser
 * (`parseTemplate`), whose syntax tree of each `{{ … }}` is walked here. Nothing is executed: no dynamic code, no data-built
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
export type Comparator = ExpressionComparator;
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

function toOperand(operand: ExpressionOperand): Operand {
  if (operand.kind === "literal") return { kind: "literal", value: operand.value };
  return { kind: "ref", ref: { node: operand.node, path: operand.path, text: operand.text } };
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
      // R4-10: the tree comes from the shared parser; nothing is parsed twice.
      const expression: Expression = {
        left: toOperand(segment.ast.left),
        cmp: segment.ast.cmp,
        right: segment.ast.right === null ? null : toOperand(segment.ast.right),
      };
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
  /** Counts produced text against the case's 2 MB budget (S4-2); may throw the limit. */
  charge?: (characters: number) => void;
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
    const piece = part.kind === "literal" ? part.text : toText(evaluateExpression(part.expression, scope, missing));
    // S4-2: one joined text is capped; a larger one ends the run as a limit.
    if (out.length + piece.length > MAX_EXPRESSION_TEXT) throw new SimulationLimitError();
    out += piece;
  }
  scope.charge?.(out.length);
  return { value: out, missing };
}

/**
 * The references of a FlowSpec value that resolve to `undefined`, the same
 * list `evaluateValue` reports, without building any text (check S1, S4-2).
 */
export function missingRefs(value: unknown, scope: EvalScope): Ref[] {
  if (typeof value !== "string" || !value.includes("{{")) return [];
  const template = parseText(value);
  if (template === null) return [];
  const missing: Ref[] = [];
  for (const part of template.parts) {
    if (part.kind !== "expression") continue;
    for (const operand of [part.expression.left, part.expression.right]) {
      if (operand?.kind === "ref" && resolveRef(operand.ref, scope) === undefined) missing.push(operand.ref);
    }
  }
  return missing;
}
