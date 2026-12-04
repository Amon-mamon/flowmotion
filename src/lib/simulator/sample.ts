import { RESERVED_NAMES } from "@/lib/flowspec/values";
import type { JsonValue } from "@/schemas/flow";
import { MAX_SAMPLE_DEPTH, MAX_SAMPLE_STRING } from "@/schemas/test-run";

import type { Literal, PathSegment } from "./evaluate";
import { SIM_NOW } from "./version";

/**
 * Fake sample values (docs/testing.md "Sample data" 3): a fixed table chosen
 * by how a field is used, else by its name. Values never come from repo text.
 * Pure and deterministic.
 */

export type JsonObject = { [key: string]: JsonValue };

/** How a demanded path is used; wins over the name rules. */
export type Usage =
  | { kind: "number" }
  | { kind: "boolean" }
  | { kind: "list" }
  | { kind: "date" }
  | { kind: "literal"; value: Literal };

export const SAMPLE_DATE = "2026-01-16";
export const SAMPLE_DATETIME = "2026-01-16T09:00:00.000Z";
export const SAMPLE_NUMBER = 42;

function lastName(path: readonly PathSegment[]): string {
  for (let index = path.length - 1; index >= 0; index -= 1) {
    const segment = path[index];
    if (typeof segment === "string") return segment;
  }
  return "";
}

/** The value table by name (testing.md, first rule that matches). */
export function valueByName(name: string): JsonValue {
  if (/^id$/i.test(name) || /(?:Id|ID|_id|-id)$/.test(name)) return "sample-id-1";
  if (/^(?:is|has)(?:[A-Z]|_)/.test(name)) return true;
  const n = name.toLowerCase().replace(/[_-]/g, "");
  if (n.includes("email")) return "alex.morgan@example.com";
  if (n === "firstname") return "Alex";
  if (n === "lastname") return "Morgan";
  if (n.includes("name")) return "Alex Morgan";
  if (n.includes("phone")) return "+1 555 0100";
  if (n.endsWith("date") || n.endsWith("day")) return SAMPLE_DATE;
  if (n.endsWith("at") || n.endsWith("time")) return SAMPLE_DATETIME;
  if (["amount", "price", "total", "cost", "count", "qty", "quantity"].some((word) => n.includes(word))) {
    return SAMPLE_NUMBER;
  }
  if (n === "enabled" || n === "active" || n === "verified") return true;
  if (n.includes("url") || n.includes("link")) return "https://example.com/sample";
  if (n.includes("status") || n.includes("state")) return "active";
  if (["password", "secret", "token", "key"].some((word) => n.includes(word))) return "sample-value";
  return "sample text";
}

function literalTyped(value: Literal): JsonValue {
  if (typeof value === "number") return SAMPLE_NUMBER;
  if (typeof value === "boolean") return true;
  return "sample text";
}

/** The sample value for a demanded path: usage first, then the name rules. */
export function sampleValue(path: readonly PathSegment[], usage: Usage | null): JsonValue {
  if (usage !== null) {
    if (usage.kind === "number") return SAMPLE_NUMBER;
    if (usage.kind === "boolean") return true;
    if (usage.kind === "list") return [{}, {}];
    if (usage.kind === "date") return SIM_NOW;
    return literalTyped(usage.value);
  }
  return valueByName(lastName(path));
}

/** The second item of a list or the second row: "2" in place of "1", "-2" after other text. */
export function secondItem(value: JsonValue): JsonValue {
  if (typeof value === "string") {
    if (/-1$/.test(value)) return `${value.slice(0, -1)}2`;
    return capSample(`${value}-2`);
  }
  if (Array.isArray(value)) return value.map(secondItem);
  if (value !== null && typeof value === "object") {
    return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, secondItem(item)]));
  }
  return value;
}

/** Strings in sample data are at most 200 characters. */
export function capSample(text: string): string {
  return text.length > MAX_SAMPLE_STRING ? text.slice(0, MAX_SAMPLE_STRING) : text;
}

export function cloneJson<T extends JsonValue>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}

const isObject = (value: JsonValue | undefined): value is JsonObject =>
  value !== null && value !== undefined && typeof value === "object" && !Array.isArray(value);

/** Levels of objects and lists in `value`: 0 for a scalar, 1 for `{}` or `[1]`, 2 for `[{}]`. */
export function nestingOf(value: JsonValue): number {
  if (value === null || typeof value !== "object") return 0;
  let deepest = 0;
  for (const child of Array.isArray(value) ? value : Object.values(value)) deepest = Math.max(deepest, nestingOf(child));
  return 1 + deepest;
}

/**
 * Writes `value` at `path` inside `root`, creating objects (or lists before an
 * index). A scalar in the way is replaced. With `keepContainers`, an existing
 * object or list at the end is left alone. A write that would put an object
 * or list past the sample depth cap (`isSampleData`) is skipped (R4-2).
 * Returns false when nothing was written.
 */
export function setPath(
  root: JsonObject,
  path: readonly PathSegment[],
  value: JsonValue,
  keepContainers = false,
): boolean {
  if (path.length === 0 || path.length + nestingOf(value) > MAX_SAMPLE_DEPTH) return false;
  let current: JsonObject | JsonValue[] = root;
  for (let index = 0; index < path.length; index += 1) {
    const segment = path[index] as PathSegment;
    const last = index === path.length - 1;
    const next = path[index + 1];
    if (Array.isArray(current)) {
      if (typeof segment !== "number" || segment > 100) return false;
      while (current.length <= segment) current.push({});
      if (last) {
        const existing: JsonValue | undefined = current[segment];
        if (keepContainers && existing !== null && typeof existing === "object") return false;
        current[segment] = value;
        return true;
      }
      let child: JsonValue | undefined = current[segment];
      if (child === null || typeof child !== "object") {
        child = typeof next === "number" ? [] : {};
        current[segment] = child;
      }
      current = child;
      continue;
    }
    const key = String(segment);
    if (last) {
      const existing = Object.hasOwn(current, key) ? current[key] : undefined;
      if (keepContainers && existing !== null && typeof existing === "object") return false;
      current[key] = value;
      return true;
    }
    let child: JsonValue | undefined = Object.hasOwn(current, key) ? current[key] : undefined;
    if (child === null || child === undefined || typeof child !== "object") {
      child = typeof next === "number" ? [] : {};
      current[key] = child;
    }
    current = child;
  }
  return false;
}

/** Removes the value at `path` (own properties only). */
export function deletePath(root: JsonObject, path: readonly PathSegment[]): void {
  let current: JsonValue = root;
  for (let index = 0; index < path.length - 1; index += 1) {
    const segment = path[index] as PathSegment;
    if (Array.isArray(current)) {
      if (typeof segment !== "number") return;
      const next: JsonValue | undefined = current[segment];
      if (next === undefined) return;
      current = next;
    } else if (isObject(current)) {
      const key = String(segment);
      if (!Object.hasOwn(current, key)) return;
      current = current[key] as JsonValue;
    } else {
      return;
    }
  }
  const lastSegment = path[path.length - 1];
  if (lastSegment === undefined) return;
  if (isObject(current) && Object.hasOwn(current, String(lastSegment))) delete current[String(lastSegment)];
}

/**
 * `value` made valid sample data (R4-2, last resort): objects and lists at the
 * depth cap become null, strings and keys are capped, numbers that are not
 * finite become null, reserved keys are dropped. Total and deterministic.
 */
export function toSampleData(value: JsonValue, depth = 0): JsonValue {
  if (typeof value === "string") return capSample(value);
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (value === null || typeof value !== "object") return value;
  if (depth >= MAX_SAMPLE_DEPTH) return null;
  if (Array.isArray(value)) return value.map((item) => toSampleData(item, depth + 1));
  const out: JsonObject = {};
  for (const [key, item] of Object.entries(value)) {
    if (key.length > MAX_SAMPLE_STRING || RESERVED_NAMES.has(key)) continue;
    out[key] = toSampleData(item, depth + 1);
  }
  return out;
}
