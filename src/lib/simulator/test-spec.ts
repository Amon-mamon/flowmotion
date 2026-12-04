import type { Condition, ConditionOp } from "@/lib/flowspec/values";
import type { JsonValue } from "@/schemas/flow";
import type { FlowSpec, FlowSpecNode } from "@/schemas/flowspec";
import {
  MAX_TEST_CASES,
  MAX_TESTSPEC_BYTES,
  testSpecSchema,
  type PayloadField,
  type TestCase,
  type TestSpec,
} from "@/schemas/test-run";

import { isReadNode } from "./actions";
import { asNumber, readPathValue, refsOf, singleRef, type Literal } from "./evaluate";
import { buildModel, isTier2, outputLabels, parsedParams, shortType, type FlowModel } from "./model";
import { traceInputPath, traceRef, type Origin } from "./origin";
import type {
  AirtableParams,
  ConditionsParams,
  DateTimeParams,
  GithubParams,
  Pair,
  SheetsParams,
  SplitOutParams,
  SqlParams,
  SwitchParams,
  WebhookParams,
} from "./params";
import { simulate } from "./run";
import {
  capSample,
  cloneJson,
  deletePath,
  sampleValue,
  secondItem,
  setPath,
  toSampleData,
  valueByName,
  type JsonObject,
  type Usage,
} from "./sample";
import { SIM_NOW, type Deadline } from "./version";

/**
 * `buildTestSpec(spec, payloadFields)` (docs/testing.md "TestSpec" and
 * "Sample data"): sample data and test cases built by our code from the
 * checked FlowSpec, never by the model (D-102). Pure and deterministic: the
 * same input gives a deep-equal output.
 */

export const BASE_CASE_NAME = "Sample run";
const CASE_NAME_MAX = 120;
const OTHER_SUFFIX = "-other";

/** n8n's schedule trigger output at `SIM_NOW`. */
export const SCHEDULE_TRIGGER_ITEM: JsonObject = {
  timestamp: SIM_NOW,
  "Readable date": "January 15th 2026, 9:00:00 am",
  "Readable time": "9:00:00 am",
  "Day of week": "Thursday",
  Year: "2026",
  Month: "January",
  "Day of month": "15",
  Hour: "09",
  Minute: "00",
  Second: "00",
  Timezone: "UTC (UTC+00:00)",
};

/** Fixed base shapes of the fake responses (testing.md "Fake responses"). */
const MOCK_BASES: Readonly<Record<string, JsonObject>> = {
  httpRequest: {},
  emailSend: { messageId: "sample-message-1" },
  gmail: { id: "sample-message-1", threadId: "sample-thread-1" },
  slack: { ok: true, ts: "1768467600.000100" },
  discord: { id: "sample-message-1" },
  telegram: { message_id: 1 },
  notion: { id: "sample-page-1" },
};

/** A literal FlowSpec value (no expression), else null. */
function literalOf(value: unknown): Literal | null {
  if (typeof value === "number" || typeof value === "boolean") return value;
  if (typeof value === "string" && !value.includes("{{")) return value;
  return null;
}

/** A written value as sample data: the literal (capped), or the name rule for an expression. */
function writtenSample(name: string, value: unknown): JsonValue {
  const literal = literalOf(value);
  if (literal === null) return valueByName(name);
  return typeof literal === "string" ? capSample(literal) : literal;
}

const pathKey = (origin: Origin): string =>
  `${origin.kind === "trigger" ? "trigger" : `node:${origin.key}`}|${JSON.stringify(origin.path)}`;

interface Demand {
  origin: Origin;
  usage: Usage | null;
}

/** Usage of a condition's left side (testing.md "Values", by usage). */
function conditionUsage(condition: Condition): Usage | null {
  const op = condition.op;
  if (op === "gt" || op === "gte" || op === "lt" || op === "lte") return { kind: "number" };
  if (op === "isTrue" || op === "isFalse") return { kind: "boolean" };
  if (op === "equals" || op === "notEquals") {
    const literal = literalOf(condition.right);
    if (literal !== null) return { kind: "literal", value: literal };
  }
  return null;
}

/** The sample objects of one case: the trigger item and every tier-2 node's fake rows. */
interface Sample {
  trigger: JsonObject;
  mocks: Map<string, JsonObject[]>;
}

function cloneSample(sample: Sample): Sample {
  return {
    trigger: cloneJson(sample.trigger),
    mocks: new Map([...sample.mocks].map(([key, rows]) => [key, rows.map((row) => cloneJson(row))])),
  };
}

function rootsOf(sample: Sample, origin: Origin): JsonObject[] {
  if (origin.kind === "trigger") return [sample.trigger];
  return sample.mocks.get(origin.key) ?? [];
}

class Builder {
  readonly model: FlowModel;
  private readonly demands = new Map<string, Demand>();

  constructor(
    readonly spec: FlowSpec,
    readonly payloadFields: readonly PayloadField[],
  ) {
    this.model = buildModel(spec);
  }

  private nodes(): FlowSpecNode[] {
    return this.model.order.map((key) => this.model.byKey.get(key)!).filter((node) => node !== undefined);
  }

  /** Records a demanded path; the first usage given wins. */
  private demand(origins: readonly Origin[], usage: Usage | null): void {
    for (const origin of origins) {
      const key = pathKey(origin);
      const existing = this.demands.get(key);
      if (existing === undefined) this.demands.set(key, { origin, usage });
      else if (existing.usage === null && usage !== null) existing.usage = usage;
    }
  }

  /** Origins of a value that is exactly one reference, else []. */
  originsOf(nodeKey: string, value: unknown): Origin[] {
    const ref = singleRef(value);
    return ref === null ? [] : traceRef(this.model, nodeKey, ref);
  }

  /** Step 1: demanded paths and their usage. */
  collectDemands(): void {
    for (const node of this.nodes()) {
      const type = shortType(node.nodeType);
      if (type === "if" || type === "filter") {
        for (const condition of parsedParams<ConditionsParams>(node)?.conditions ?? []) {
          this.demand(this.originsOf(node.key, condition.left), conditionUsage(condition));
        }
      }
      if (type === "dateTime") {
        const params = parsedParams<DateTimeParams>(node);
        if (params?.operation === "format") this.demand(this.originsOf(node.key, params.value), { kind: "date" });
      }
      if (type === "splitOut") {
        const params = parsedParams<SplitOutParams>(node);
        if (params !== null) this.demand(traceInputPath(this.model, node.key, params.field.split(".")), { kind: "list" });
      }
      const stack: unknown[] = [node.params];
      while (stack.length > 0) {
        const value = stack.pop();
        if (typeof value === "string") {
          for (const ref of refsOf(value)) this.demand(traceRef(this.model, node.key, ref), null);
        } else if (Array.isArray(value)) stack.push(...value);
        else if (value !== null && typeof value === "object") stack.push(...Object.values(value));
      }
    }
  }

  /** Step 2: the trigger item and the fake responses with every demanded path filled. */
  baseSample(): Sample {
    const trigger = this.triggerItem();
    const mocks = new Map<string, JsonObject[]>();
    for (const node of this.nodes()) {
      if (isTier2(node)) mocks.set(node.key, [this.mockBase(node)]);
    }
    const sample: Sample = { trigger, mocks };
    const lists: Demand[] = [];
    // Shorter paths first, so a deeper demand fills inside the container.
    const ordered = [...this.demands.values()].sort((a, b) => a.origin.path.length - b.origin.path.length);
    for (const demand of ordered) {
      const value = sampleValue(demand.origin.path, demand.usage);
      for (const root of rootsOf(sample, demand.origin)) setPath(root, demand.origin.path, value, true);
      if (demand.usage?.kind === "list") lists.push(demand);
    }
    // A list holds 2 objects: the second is the first with "2" values.
    for (const demand of lists) {
      for (const root of rootsOf(sample, demand.origin)) {
        let list: JsonValue | undefined = root;
        for (const segment of demand.origin.path) {
          list = list !== null && typeof list === "object" && !Array.isArray(list) ? list[String(segment)] : undefined;
        }
        if (Array.isArray(list) && list.length >= 1) list[1] = secondItem(list[0] as JsonValue);
      }
    }
    // Reads return 2 rows.
    for (const node of this.nodes()) {
      if (!isTier2(node) || !isReadNode(node)) continue;
      const rows = mocks.get(node.key)!;
      const second = secondItem(rows[0] as JsonValue) as JsonObject;
      if (shortType(node.nodeType) === "googleSheets") {
        rows[0]!.row_number = 2;
        second.row_number = 3;
      }
      rows.push(second);
    }
    return sample;
  }

  private triggerItem(): JsonObject {
    const trigger = this.model.trigger;
    if (trigger === undefined) return {};
    const type = shortType(trigger.nodeType);
    if (type === "scheduleTrigger") return cloneJson(SCHEDULE_TRIGGER_ITEM);
    if (type !== "webhook") return {};
    const params = parsedParams<WebhookParams>(trigger);
    const item: JsonObject = {
      headers: { "content-type": "application/json", "user-agent": "flow-motion-test" },
      params: {},
      query: {},
      body: {},
      webhookUrl: `https://n8n.example.com/webhook/${params?.path ?? "flow"}`,
      executionMode: "production",
    };
    for (const field of this.payloadFields) {
      setPath(item, [field.location, field.name], valueByName(field.name), true);
    }
    return item;
  }

  private mockBase(node: FlowSpecNode): JsonObject {
    const type = shortType(node.nodeType);
    const base = MOCK_BASES[type];
    if (base !== undefined) return cloneJson(base);
    const pairs = (list: readonly Pair[]): JsonObject =>
      Object.fromEntries(list.map((pair) => [pair.name, writtenSample(pair.name, pair.value)]));
    if (type === "airtable") {
      return { id: "recSample0001", fields: pairs(parsedParams<AirtableParams>(node)?.fields ?? []) };
    }
    if (type === "github") {
      const params = parsedParams<GithubParams>(node);
      return { number: 1, title: writtenSample("title", params?.title ?? "") };
    }
    if (type === "googleSheets") {
      const params = parsedParams<SheetsParams>(node);
      return params?.operation === "append" ? pairs(params.columns) : {};
    }
    if (type === "postgres" || type === "supabase") {
      const params = parsedParams<SqlParams>(node);
      return params?.operation === "insert" ? pairs(params.columns) : {};
    }
    return {};
  }

  /** The current sample value at an origin (first root). */
  private currentValue(sample: Sample, origin: Origin): JsonValue | undefined {
    const root = rootsOf(sample, origin)[0];
    return root === undefined ? undefined : readPathValue(root, origin.path);
  }

  private assign(sample: Sample, origins: readonly Origin[], value: JsonValue | "remove" | "present"): void {
    for (const origin of origins) {
      for (const root of rootsOf(sample, origin)) {
        if (value === "remove") deletePath(root, origin.path);
        else if (value === "present") setPath(root, origin.path, sampleValue(origin.path, this.demands.get(pathKey(origin))?.usage ?? null), true);
        else setPath(root, origin.path, value);
      }
    }
  }

  /**
   * Makes one condition true or false by changing the sample at its left
   * side's origin. False when the left side is not fillable.
   */
  setCondition(sample: Sample, node: FlowSpecNode, condition: Condition, wanted: boolean): boolean {
    const left = this.originsOf(node.key, condition.left);
    if (left.length === 0) return false;
    const op: ConditionOp = condition.op;
    const rightLiteral = literalOf(condition.right);
    const rightOrigins = this.originsOf(node.key, condition.right);
    // Two references compared: both get the first one's value (or a different one).
    if ((op === "equals" || op === "notEquals") && rightLiteral === null && rightOrigins.length > 0) {
      const first = this.currentValue(sample, left[0]!);
      const same = (op === "equals") === wanted;
      const base = first === undefined ? valueByName("") : first;
      this.assign(sample, rightOrigins, same ? base : other(base));
      return true;
    }
    if (op === "exists" || op === "notExists") {
      this.assign(sample, left, (op === "exists") === wanted ? "present" : "remove");
      return true;
    }
    if (op === "isTrue" || op === "isFalse") {
      this.assign(sample, left, (op === "isTrue") === wanted);
      return true;
    }
    if (rightLiteral === null) return false;
    if (op === "equals" || op === "notEquals") {
      const equal = (op === "equals") === wanted;
      this.assign(sample, left, equal ? sampleLiteral(rightLiteral) : other(sampleLiteral(rightLiteral)));
      return true;
    }
    if (op === "contains" || op === "notContains") {
      const text = String(rightLiteral);
      const contains = (op === "contains") === wanted;
      const without = "sample text".includes(text) ? "sample-other" : "sample text";
      this.assign(sample, left, contains ? capSample(`sample ${text}`) : without);
      return true;
    }
    const number = asNumber(rightLiteral);
    if (number === null) return false;
    // gt / gte / lt / lte.
    const truthy: Record<string, number> = { gt: number + 1, gte: number, lt: number - 1, lte: number };
    const falsy: Record<string, number> = { gt: number - 1, gte: number - 1, lt: number + 1, lte: number + 1 };
    this.assign(sample, left, (wanted ? truthy : falsy)[op]!);
    return true;
  }

  /** Step 4: the base case satisfies every condition (and takes every switch's first case). */
  applyBase(sample: Sample): void {
    for (const node of this.nodes()) {
      const type = shortType(node.nodeType);
      if (type === "if" || type === "filter") {
        for (const condition of parsedParams<ConditionsParams>(node)?.conditions ?? []) {
          this.setCondition(sample, node, condition, true);
        }
      }
      if (type === "switch") {
        const params = parsedParams<SwitchParams>(node);
        const first = params?.cases[0];
        if (params !== null && first !== undefined) this.assign(sample, this.originsOf(node.key, params.value), first);
      }
    }
  }

  /** Step 5: a variant of the base that takes `output` of a branch node; null when not fillable. */
  target(base: Sample, node: FlowSpecNode, output: number): Sample | null {
    const sample = cloneSample(base);
    const type = shortType(node.nodeType);
    if (type === "if" || type === "filter") {
      const params = parsedParams<ConditionsParams>(node);
      if (params === null) return null;
      if (output === 0) {
        const ok = params.conditions.map((condition) => this.setCondition(sample, node, condition, true));
        return ok.some(Boolean) ? sample : null;
      }
      const list = params.combine === "and" ? params.conditions.slice(0, 1) : params.conditions;
      const ok = list.map((condition) => this.setCondition(sample, node, condition, false));
      return ok.length > 0 && ok.every(Boolean) ? sample : null;
    }
    if (type === "switch") {
      const params = parsedParams<SwitchParams>(node);
      if (params === null) return null;
      const origins = this.originsOf(node.key, params.value);
      if (origins.length === 0) return null;
      const value = params.cases[output] ?? fallbackValue(params.cases);
      this.assign(sample, origins, value);
      return sample;
    }
    return null;
  }

  toCase(sample: Sample, index: number, name: string, target: TestCase["target"]): TestCase {
    const mocks: Record<string, JsonObject[]> = {};
    for (const [key, rows] of sample.mocks) mocks[key] = rows;
    return {
      id: `case-${index}`,
      name: name.length > CASE_NAME_MAX ? name.slice(0, CASE_NAME_MAX) : name,
      target,
      trigger: sample.trigger,
      mocks,
    };
  }
}

function sampleLiteral(value: Literal): JsonValue {
  return typeof value === "string" ? capSample(value) : value;
}

/** A value different from `value` of the same kind. */
function other(value: JsonValue): JsonValue {
  if (typeof value === "number") return value + 1;
  if (typeof value === "boolean") return !value;
  if (typeof value === "string") return capSample(`${value}${OTHER_SUFFIX}`);
  return `sample${OTHER_SUFFIX}`;
}

/** A switch value equal to no case. */
function fallbackValue(cases: readonly (string | number)[]): JsonValue {
  const numbers = cases.filter((item): item is number => typeof item === "number");
  if (numbers.length === cases.length && numbers.length > 0) return Math.max(...numbers) + 1;
  let value = `sample${OTHER_SUFFIX}`;
  while (cases.includes(value)) value = `${value}${OTHER_SUFFIX}`;
  return value;
}

/** The branch outputs of a node: if (2), switch (cases + fallback), filter (kept 0, removed 1). */
export function branchOutputs(node: FlowSpecNode): { output: number; label: string }[] {
  const type = shortType(node.nodeType);
  if (type === "filter") {
    return [
      { output: 0, label: "kept" },
      { output: 1, label: "removed" },
    ];
  }
  if (type === "if" || type === "switch") return outputLabels(node).map((label, output) => ({ output, label }));
  return [];
}

function serializedBytes(value: unknown): number {
  return new TextEncoder().encode(JSON.stringify(value)).length;
}

export interface BuildTestSpecOptions {
  /**
   * The shared 5 s budget (S4-1): every internal run uses it, and no new case
   * is added once it is spent. Pass the same deadline to the final `simulate`.
   * The cases built before it ran out are a prefix of the unlimited result.
   */
  deadline?: Deadline;
}

/** A TestSpec that `testSpecSchema` accepts, built from `cases` (R4-2): never throws. */
function finalTestSpec(fields: PayloadField[], cases: TestCase[]): TestSpec {
  const parsed = testSpecSchema.safeParse({ version: 1, payloadFields: fields, cases });
  if (parsed.success) return parsed.data;
  // Last resorts: the samples made valid; then the base case alone; then an empty base case.
  const sanitize = (testCase: TestCase): TestCase => {
    const mocks: Record<string, JsonObject[]> = {};
    for (const [key, rows] of Object.entries(testCase.mocks)) {
      mocks[key] = rows.map((row) => toSampleData(row as JsonObject) as JsonObject);
    }
    return { ...testCase, trigger: toSampleData(testCase.trigger as JsonObject) as JsonObject, mocks };
  };
  for (const attempt of [cases.map(sanitize), cases.slice(0, 1).map(sanitize)]) {
    const retry = testSpecSchema.safeParse({ version: 1, payloadFields: fields, cases: attempt });
    if (retry.success) return retry.data;
  }
  return { version: 1, payloadFields: [], cases: [{ id: "case-1", name: BASE_CASE_NAME, target: null, trigger: {}, mocks: {} }] };
}

export function buildTestSpec(
  spec: FlowSpec,
  payloadFields: readonly PayloadField[],
  options: BuildTestSpecOptions = {},
): TestSpec {
  const { deadline } = options;
  const builder = new Builder(spec, payloadFields);
  builder.collectDemands();
  const base = builder.baseSample();
  builder.applyBase(base);
  const fields = [...payloadFields];
  const cases: TestCase[] = [builder.toCase(cloneSample(base), 1, BASE_CASE_NAME, null)];

  const covered = new Set<string>();
  const record = (testCase: TestCase) => {
    const result = simulate(spec, { version: 1, payloadFields: fields, cases: [testCase] }, { deadline });
    for (const key of result.branchHits.keys()) covered.add(key);
  };
  record(cases[0]!);

  for (const key of builder.model.order) {
    const node = builder.model.byKey.get(key)!;
    for (const { output, label } of branchOutputs(node)) {
      if (cases.length >= MAX_TEST_CASES || deadline?.expired() === true) break;
      if (covered.has(`${node.key}:${output}`)) continue;
      const variant = builder.target(base, node, output);
      if (variant === null) continue;
      const testCase = builder.toCase(variant, cases.length + 1, `${node.label}: ${label}`, { nodeKey: node.key, output });
      cases.push(testCase);
      record(testCase);
    }
  }

  let kept = cases;
  while (kept.length > 1 && serializedBytes({ version: 1, payloadFields: fields, cases: kept }) > MAX_TESTSPEC_BYTES) {
    kept = kept.slice(0, -1);
  }
  return finalTestSpec(fields, kept);
}

