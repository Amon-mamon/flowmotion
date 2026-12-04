import type { Condition } from "@/lib/flowspec/values";

import { asNumber, evaluateValue, singleRef, toText, type EvalScope, type Resolved } from "./evaluate";

/**
 * Condition operators as the profiles emit them (`conditions.ts`, loose type
 * validation; docs/testing.md "Condition operators"). A value that cannot be
 * converted to the operator's type is check S3. Pure.
 */

export type ConditionOutcome = { ok: true; result: boolean } | { ok: false; problem: string };

type OperandType = "number" | "boolean" | "text";

const TYPE_WORDS: Readonly<Record<OperandType, string>> = {
  number: "a number",
  boolean: "true or false",
  text: "text",
};

/** How a value is named in an S3 sentence (contract section 11 "Phase 4" P3). */
export function describeValue(value: Resolved): string {
  if (value === undefined || value === null || value === "") return "empty";
  if (Array.isArray(value)) return "a list";
  if (typeof value === "object") return "an object";
  if (typeof value === "number") return "a number";
  if (typeof value === "boolean") return "true or false";
  return "text";
}

/** The reference as written (`$json.start_date`), or the value as written when it is not one reference. */
export function writtenRef(value: unknown): string {
  const ref = singleRef(value);
  return ref !== null ? ref.text : String(value);
}

function asBoolean(value: Resolved): boolean | null {
  if (typeof value === "boolean") return value;
  if (value === "true") return true;
  if (value === "false") return false;
  return null;
}

function asText(value: Resolved): string | null {
  if (value === null) return "";
  if (typeof value === "string" || typeof value === "number" || typeof value === "boolean") return String(value);
  return null;
}

type Converted = { ok: true; value: number | boolean | string } | { ok: false };

function convert(value: Resolved, type: OperandType): Converted {
  const out = type === "number" ? asNumber(value) : type === "boolean" ? asBoolean(value) : asText(value);
  return out === null ? { ok: false } : { ok: true, value: out };
}

function equalsType(condition: Condition): OperandType {
  if (typeof condition.right === "number") return "number";
  if (typeof condition.right === "boolean") return "boolean";
  return "text";
}

function s3(written: unknown, type: OperandType, value: Resolved): ConditionOutcome {
  return {
    ok: false,
    problem: `Compares ${writtenRef(written)} as ${TYPE_WORDS[type]}, but its value is ${describeValue(value)}.`,
  };
}

export function evaluateCondition(condition: Condition, scope: EvalScope): ConditionOutcome {
  const left = evaluateValue(condition.left, scope).value;
  if (condition.op === "exists") return { ok: true, result: left !== undefined };
  if (condition.op === "notExists") return { ok: true, result: left === undefined };
  // A missing value is check S1 (recorded by the caller); the condition is not met.
  if (left === undefined) return { ok: true, result: false };

  if (condition.op === "isTrue" || condition.op === "isFalse") {
    const value = asBoolean(left);
    if (value === null) return s3(condition.left, "boolean", left);
    return { ok: true, result: condition.op === "isTrue" ? value : !value };
  }

  const type: OperandType =
    condition.op === "equals" || condition.op === "notEquals"
      ? equalsType(condition)
      : condition.op === "contains" || condition.op === "notContains"
        ? "text"
        : "number";
  const right = evaluateValue(condition.right, scope).value;
  if (right === undefined) return { ok: true, result: false };
  const a = convert(left, type);
  if (!a.ok) return s3(condition.left, type, left);
  const b = convert(right, type);
  if (!b.ok) return s3(condition.right, type, right);

  switch (condition.op) {
    case "equals":
      return { ok: true, result: a.value === b.value };
    case "notEquals":
      return { ok: true, result: a.value !== b.value };
    case "contains":
      return { ok: true, result: String(a.value).includes(String(b.value)) };
    case "notContains":
      return { ok: true, result: !String(a.value).includes(String(b.value)) };
    case "gt":
      return { ok: true, result: (a.value as number) > (b.value as number) };
    case "gte":
      return { ok: true, result: (a.value as number) >= (b.value as number) };
    case "lt":
      return { ok: true, result: (a.value as number) < (b.value as number) };
    case "lte":
      return { ok: true, result: (a.value as number) <= (b.value as number) };
    default:
      return { ok: true, result: false };
  }
}

/**
 * Switch matching: number cases compare numerically, text cases as text. The
 * index of the first matching case, or -1. The value's text is built once and
 * counted against the case budget (S4-2).
 */
export function switchIndex(value: Resolved, cases: readonly (string | number)[], scope: EvalScope): number {
  let text: string | null = null;
  return cases.findIndex((item) => {
    if (typeof item === "number") return asNumber(value) === item;
    if (value === undefined) return false;
    if (text === null) {
      text = toText(value);
      scope.charge?.(text.length);
    }
    return text === item;
  });
}
