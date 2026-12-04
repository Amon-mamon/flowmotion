import type { Condition } from "@/lib/flowspec/values";
import type { JsonValue } from "@/schemas/flow";
import type { FlowSpec, FlowSpecNode } from "@/schemas/flowspec";
import type { PayloadField, TestCase, TestSpec } from "@/schemas/test-run";

import { buildAction, isReadNode, type RawAction } from "./actions";
import { describeValue, evaluateCondition, switchIndex, writtenRef } from "./conditions";
import {
  evaluateValue,
  missingRefs,
  readPathValue,
  refsOf,
  singleRef,
  type EvalScope,
  type Ref,
  type Resolved,
} from "./evaluate";
import { buildModel, isTier2, parsedParams, shortType, WEBHOOK_ROOTS, type FlowModel } from "./model";
import { inputIsWebhookPassThrough, traceRef } from "./origin";
import type {
  AggregateParams,
  ConditionsParams,
  DateTimeParams,
  LimitParams,
  RemoveDuplicatesParams,
  RenameKeysParams,
  SetParams,
  SortParams,
  SplitInBatchesParams,
  SplitOutParams,
  SqlParams,
  SwitchParams,
} from "./params";
import { cloneJson, type JsonObject } from "./sample";
import {
  MAX_ITEM_BYTES_PER_CASE,
  MAX_ITEMS_PER_CONNECTION,
  MAX_LOOP_ROUNDS,
  MAX_NODE_RUNS_PER_CASE,
  createDeadline,
  REDACT_LOOKAHEAD,
  SIM_NOW,
  SimulationLimitError,
  type Deadline,
} from "./version";

/**
 * The simulator engine (docs/testing.md "Simulator engine"). Runs a checked
 * FlowSpec on the TestSpec's sample data, node by node, in n8n v1 order, and
 * records per step what came in, what went out, what would have been sent,
 * and the checks S1-S3. Nothing calls out. Pure and deterministic; the only
 * outside input is an optional deadline (a clock) that can end a run after
 * 5 s. Every node run, every item, and every produced text is bounded (S4-2).
 */

export type ProblemRule = "S1" | "S2" | "S3";
export interface RawProblem {
  rule: ProblemRule;
  text: string;
}

export interface StepRecord {
  runs: number;
  itemsIn: number;
  itemsOut: number;
  /** Output indexes that got items. */
  outputsTaken: Set<number>;
  firstInput: JsonObject[] | null;
  firstOutput: JsonObject[] | null;
  action: RawAction | null;
  actionCount: number;
  problems: RawProblem[];
  stopped: boolean;
}

export interface CaseRecord {
  id: string;
  name: string;
  trigger: JsonObject;
  /** Reached stopAndError. */
  stopped: boolean;
  steps: Map<string, StepRecord>;
}

export type RunError = "limit" | "internal";

export interface SimulationResult {
  error: RunError | null;
  cases: CaseRecord[];
  /** Branch key `<nodeKey>:<output>` → ids of the cases whose items took it (filter: 0 kept, 1 removed). */
  branchHits: Map<string, string[]>;
}

export interface SimulateOptions {
  /**
   * The shared 5 s budget (S4-1): pass the same deadline to `buildTestSpec`
   * and to the run. Wins over `clock`.
   */
  deadline?: Deadline;
  /** Milliseconds clock: a fresh 5 s budget for this run only. Without either, no time limit. */
  clock?: () => number;
}

const LimitError = SimulationLimitError;

const MAX_PROBLEMS_PER_STEP = 10;
/** Cut again to 300 by `buildTestRun` after redaction (S4-3). */
const PROBLEM_TEXT_MAX = 300 + REDACT_LOOKAHEAD;
const S1_WEBHOOK_HINT = " Webhook data is under $json.body.";

const cut = (text: string, max: number): string => (text.length > max ? text.slice(0, max) : text);
const normalizeName = (name: string): string => name.toLowerCase().replace(/[_-]/g, "");

type Outputs = JsonObject[][];

interface Work {
  key: string;
  input: number;
  items: JsonObject[];
}

interface LoopState {
  queue: JsonObject[];
  collected: JsonObject[];
  rounds: number;
  batchSize: number;
}

function asObject(value: Resolved): JsonObject {
  return value !== null && value !== undefined && typeof value === "object" && !Array.isArray(value)
    ? (value as JsonObject)
    : {};
}

/** Every value in `params` that may hold an expression, with whether a missing left side is allowed. */
function paramValues(node: FlowSpecNode): { value: unknown; allowMissing: boolean }[] {
  const out: { value: unknown; allowMissing: boolean }[] = [];
  const type = shortType(node.nodeType);
  if (type === "if" || type === "filter") {
    const params = parsedParams<ConditionsParams>(node);
    for (const condition of params?.conditions ?? []) {
      const unaryPresence = condition.op === "exists" || condition.op === "notExists";
      out.push({ value: condition.left, allowMissing: unaryPresence });
      if (condition.right !== undefined) out.push({ value: condition.right, allowMissing: false });
    }
    return out;
  }
  const stack: unknown[] = [node.params];
  while (stack.length > 0) {
    const value = stack.pop();
    if (typeof value === "string") out.push({ value, allowMissing: false });
    else if (Array.isArray(value)) stack.push(...value);
    else if (value !== null && typeof value === "object") stack.push(...Object.values(value));
  }
  return out;
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2})(?:\.(\d{1,9}))?)?(Z|[+-]\d{2}:\d{2})?)?$/;

/** An ISO date-time or `yyyy-MM-dd` text as UTC milliseconds, or null. */
export function parseDate(value: Resolved): number | null {
  if (typeof value !== "string" || value.length > 40) return null;
  const match = DATE_PATTERN.exec(value);
  if (match === null) return null;
  const [year, month, day, hour, minute, second] = [1, 2, 3, 4, 5, 6].map((index) => Number(match[index] ?? "0"));
  const millis = Number(((match[7] ?? "") + "000").slice(0, 3));
  const zone = match[8];
  if (month! < 1 || month! > 12 || day! < 1 || day! > 31 || hour! > 23 || minute! > 59 || second! > 59) return null;
  let ms = Date.UTC(year!, month! - 1, day!, hour!, minute!, second!, millis);
  const check = new Date(Date.UTC(year!, month! - 1, day!));
  if (check.getUTCDate() !== day) return null;
  if (zone !== undefined && zone !== "Z") {
    const sign = zone.startsWith("-") ? -1 : 1;
    const offset = Number(zone.slice(1, 3)) * 60 + Number(zone.slice(4, 6));
    ms -= sign * offset * 60_000;
  }
  return ms;
}

export function formatDate(ms: number, format: "yyyy-MM-dd" | "yyyy-MM-dd HH:mm" | "iso"): string {
  const iso = new Date(ms).toISOString();
  if (format === "iso") return iso;
  if (format === "yyyy-MM-dd") return iso.slice(0, 10);
  return `${iso.slice(0, 10)} ${iso.slice(11, 16)}`;
}

function sortCompare(a: Resolved, b: Resolved): number {
  const rank = (value: Resolved) => (typeof value === "number" ? 0 : typeof value === "string" ? 1 : 2);
  const ra = rank(a);
  const rb = rank(b);
  if (ra !== rb) return ra - rb;
  if (typeof a === "number" && typeof b === "number") return a - b;
  if (typeof a === "string" && typeof b === "string") return a < b ? -1 : a > b ? 1 : 0;
  const ta = JSON.stringify(a ?? null);
  const tb = JSON.stringify(b ?? null);
  return ta < tb ? -1 : ta > tb ? 1 : 0;
}

function canonical(value: Resolved): string {
  return JSON.stringify(value ?? null, (_key, item: unknown) => {
    if (item === null || typeof item !== "object" || Array.isArray(item)) return item;
    const record = item as Record<string, unknown>;
    return Object.fromEntries(Object.keys(record).sort().map((key) => [key, record[key]]));
  });
}

class CaseRunner {
  readonly record: CaseRecord;
  private readonly stack: Work[] = [];
  private readonly mergeBuffers = new Map<string, JsonObject[][]>();
  private readonly loops = new Map<string, LoopState>();
  private readonly lastOutput = new Map<string, JsonObject[]>();
  private runs = 0;
  private bytes = 0;
  private halted = false;
  private readonly s2Done = new Set<string>();

  constructor(
    private readonly model: FlowModel,
    private readonly testCase: TestCase,
    private readonly payloadFields: readonly PayloadField[],
    private readonly branchHits: Map<string, string[]>,
    private readonly deadline: Deadline | null,
  ) {
    this.record = {
      id: testCase.id,
      name: testCase.name,
      trigger: cloneJson(testCase.trigger as JsonObject),
      stopped: false,
      steps: new Map(),
    };
  }

  private step(key: string): StepRecord {
    let step = this.record.steps.get(key);
    if (step === undefined) {
      step = {
        runs: 0,
        itemsIn: 0,
        itemsOut: 0,
        outputsTaken: new Set(),
        firstInput: null,
        firstOutput: null,
        action: null,
        actionCount: 0,
        problems: [],
        stopped: false,
      };
      this.record.steps.set(key, step);
    }
    return step;
  }

  private problem(step: StepRecord, rule: ProblemRule, text: string): void {
    const capped = cut(text, PROBLEM_TEXT_MAX);
    if (step.problems.length >= MAX_PROBLEMS_PER_STEP) return;
    if (step.problems.some((item) => item.rule === rule && item.text === capped)) return;
    step.problems.push({ rule, text: capped });
  }

  private hit(key: string, output: number): void {
    const branch = `${key}:${output}`;
    const list = this.branchHits.get(branch) ?? [];
    if (!list.includes(this.testCase.id)) list.push(this.testCase.id);
    this.branchHits.set(branch, list);
  }

  private scope(item: JsonObject, index: number): EvalScope {
    return {
      charge: (characters) => this.charge(characters),
      json: item,
      node: (label) => {
        const node = this.model.byLabel.get(label);
        if (node === undefined) return undefined;
        const items = this.lastOutput.get(node.key);
        if (items === undefined || items.length === 0) return undefined;
        return items[index] ?? items[0];
      },
    };
  }

  run(): void {
    const trigger = this.model.trigger;
    if (trigger === undefined) return;
    const step = this.step(trigger.key);
    step.runs = 1;
    this.finishRun(trigger, step, [[this.record.trigger]]);
    for (;;) {
      if (this.halted) return;
      const work = this.stack.pop();
      if (work !== undefined) {
        this.runNode(work);
        continue;
      }
      if (!this.resumePending()) return;
    }
  }

  /** Runs a waiting merge or continues a loop once nothing else is pending. */
  private resumePending(): boolean {
    for (const key of this.model.order) {
      const buffers = this.mergeBuffers.get(key);
      if (buffers !== undefined && !this.reachedByPending(key)) {
        this.mergeBuffers.delete(key);
        this.execute(key, buffers[0]!.concat(buffers[1]!));
        return true;
      }
      const loop = this.loops.get(key);
      if (loop !== undefined && !this.reachedByPending(key)) {
        this.continueLoop(key, loop);
        return true;
      }
    }
    return false;
  }

  /** True when another waiting merge or loop can still send items to `key`. */
  private reachedByPending(key: string): boolean {
    for (const other of [...this.mergeBuffers.keys(), ...this.loops.keys()]) {
      if (other !== key && this.model.reach.get(other)?.has(key) === true && !this.model.reach.get(key)?.has(other)) {
        return true;
      }
    }
    return false;
  }

  private tick(): void {
    this.runs += 1;
    if (this.runs > MAX_NODE_RUNS_PER_CASE) throw new LimitError();
    this.guard();
  }

  /** The time limit, checked between node runs and inside every per-item loop (S4-2). */
  private guard(): void {
    if (this.deadline !== null && this.deadline.expired()) throw new LimitError();
  }

  /** Counts produced data against the case's 2 MB budget (S4-2). */
  private charge(characters: number): void {
    this.bytes += characters;
    if (this.bytes > MAX_ITEM_BYTES_PER_CASE) throw new LimitError();
  }

  /** Counts a value written into an item; text was already counted when it was evaluated. */
  private chargeValue(value: Resolved): void {
    if (value !== null && typeof value === "object") this.charge(JSON.stringify(value).length);
  }

  private runNode(work: Work): void {
    const node = this.model.byKey.get(work.key);
    if (node === undefined) return;
    if (shortType(node.nodeType) === "merge") {
      const buffers = this.mergeBuffers.get(work.key) ?? [[], []];
      buffers[work.input === 1 ? 1 : 0]!.push(...work.items);
      this.mergeBuffers.set(work.key, buffers);
      return;
    }
    if (shortType(node.nodeType) === "splitInBatches") {
      const params = parsedParams<SplitInBatchesParams>(node);
      const loop = this.loops.get(work.key);
      if (loop !== undefined) {
        loop.queue.push(...work.items);
        return;
      }
      const state: LoopState = { queue: [...work.items], collected: [], rounds: 0, batchSize: params?.batchSize ?? 1 };
      this.loops.set(work.key, state);
      this.continueLoop(work.key, state, work.items);
      return;
    }
    this.execute(work.key, work.items);
  }

  private continueLoop(key: string, loop: LoopState, arrived: JsonObject[] = []): void {
    const node = this.model.byKey.get(key);
    if (node === undefined) return;
    this.tick();
    const step = this.step(key);
    step.runs += 1;
    step.itemsIn += arrived.length;
    if (step.firstInput === null && arrived.length > 0) step.firstInput = arrived;
    if (loop.queue.length > 0) {
      loop.rounds += 1;
      if (loop.rounds > MAX_LOOP_ROUNDS) throw new LimitError();
      const batch = loop.queue.splice(0, loop.batchSize);
      this.finishRun(node, step, [[], batch]);
      return;
    }
    this.loops.delete(key);
    this.finishRun(node, step, [loop.collected, []]);
  }

  private execute(key: string, items: JsonObject[]): void {
    const node = this.model.byKey.get(key);
    if (node === undefined) return;
    this.tick();
    const step = this.step(key);
    step.runs += 1;
    step.itemsIn += items.length;
    if (step.firstInput === null) step.firstInput = items;
    this.checkMissing(node, step, items);
    this.checkNames(node, step);
    const outputs = this.behave(node, step, items);
    if (outputs === null) return;
    this.finishRun(node, step, outputs);
  }

  private finishRun(node: FlowSpecNode, step: StepRecord, outputs: Outputs): void {
    let produced = 0;
    for (const [index, items] of outputs.entries()) {
      if (items.length > MAX_ITEMS_PER_CONNECTION) throw new LimitError();
      if (items.length > 0) {
        step.outputsTaken.add(index);
        produced += items.length;
      }
    }
    step.itemsOut += produced;
    const firstNonEmpty = outputs.find((items) => items.length > 0);
    if (step.firstOutput === null && firstNonEmpty !== undefined) step.firstOutput = firstNonEmpty;
    // Counted item by item, so one huge output stops at the budget (S4-2).
    for (const items of outputs) {
      for (const item of items) {
        this.guard();
        this.charge(JSON.stringify(item).length);
      }
    }
    this.lastOutput.set(node.key, outputs.flat());

    const type = shortType(node.nodeType);
    if (type === "if" || type === "switch") {
      for (const [index, items] of outputs.entries()) if (items.length > 0) this.hit(node.key, index);
    }

    // Depth first: output 0's edges first, each output's edges in FlowSpec order.
    const works: Work[] = [];
    const edges = [...(this.model.outgoing.get(node.key) ?? [])].sort((a, b) => a.output - b.output);
    for (const edge of edges) {
      const items = outputs[edge.output] ?? [];
      if (items.length === 0) continue;
      if (this.model.loopBack.has(edge)) {
        const loop = this.loops.get(edge.to);
        if (loop !== undefined) {
          loop.collected.push(...items.map((item) => cloneJson(item)));
          this.step(edge.to).itemsIn += items.length;
        }
        continue;
      }
      works.push({ key: edge.to, input: edge.input, items: items.map((item) => cloneJson(item)) });
    }
    for (let index = works.length - 1; index >= 0; index -= 1) this.stack.push(works[index]!);
  }

  /** Check S1: every expression of a running node, on every item. */
  private checkMissing(node: FlowSpecNode, step: StepRecord, items: readonly JsonObject[]): void {
    const values = paramValues(node);
    if (values.length === 0) return;
    const hint =
      this.model.trigger !== undefined &&
      shortType(this.model.trigger.nodeType) === "webhook" &&
      inputIsWebhookPassThrough(this.model, node.key);
    for (const [index, item] of items.entries()) {
      this.guard();
      const scope = this.scope(item, index);
      for (const entry of values) {
        if (typeof entry.value !== "string" || !entry.value.includes("{{")) continue;
        // References only: no text is built here (S4-2).
        for (const ref of missingRefs(entry.value, scope)) {
          if (entry.allowMissing && singleRef(entry.value) === ref) continue;
          this.problem(step, "S1", this.s1Text(ref, hint));
        }
      }
    }
  }

  private s1Text(ref: Ref, webhookInput: boolean): string {
    const head = ref.path[0];
    const needsHint = webhookInput && ref.node === null && !(typeof head === "string" && WEBHOOK_ROOTS.has(head));
    return `Reads ${ref.text} but the data it receives has no such field.${needsHint ? S1_WEBHOOK_HINT : ""}`;
  }

  /** Check S2 (warning): a webhook field whose name differs from the app's only by case, `_` or `-`. */
  private checkNames(node: FlowSpecNode, step: StepRecord): void {
    if (this.s2Done.has(node.key) || this.payloadFields.length === 0) return;
    this.s2Done.add(node.key);
    for (const { value } of paramValues(node)) {
      if (typeof value !== "string" || !value.includes("{{")) continue;
      for (const ref of refsOf(value)) {
        for (const origin of traceRef(this.model, node.key, ref)) {
          if (origin.kind !== "trigger") continue;
          const [location, name] = origin.path;
          if (typeof location !== "string" || typeof name !== "string") continue;
          const fields = this.payloadFields.filter((field) => field.location === location);
          if (fields.length === 0 || fields.some((field) => field.name === name)) continue;
          const match = fields.find((field) => normalizeName(field.name) === normalizeName(name));
          if (match !== undefined) this.problem(step, "S2", `Reads ${location}.${name}, but your app's code uses ${match.name}.`);
        }
      }
    }
  }

  private stopWithS3(step: StepRecord, text: string): null {
    this.problem(step, "S3", text);
    this.halted = true;
    return null;
  }

  /** Per-node behaviour (testing.md table). null = the case ends here. */
  private behave(node: FlowSpecNode, step: StepRecord, items: JsonObject[]): Outputs | null {
    const type = shortType(node.nodeType);
    const each = <T>(fn: (item: JsonObject, scope: EvalScope, index: number) => T): T[] =>
      items.map((item, index) => {
        this.guard();
        return fn(item, this.scope(item, index), index);
      });

    switch (type) {
      case "manualTrigger":
      case "webhook":
      case "scheduleTrigger":
        return [[this.record.trigger]];
      case "if":
      case "filter": {
        const params = parsedParams<ConditionsParams>(node);
        if (params === null) return [items, []];
        const kept: JsonObject[] = [];
        const other: JsonObject[] = [];
        for (const [index, item] of items.entries()) {
          this.guard();
          const scope = this.scope(item, index);
          const results: boolean[] = [];
          for (const condition of params.conditions) {
            const outcome = evaluateCondition(condition as Condition, scope);
            if (!outcome.ok) return this.stopWithS3(step, outcome.problem);
            results.push(outcome.result);
          }
          const pass = params.combine === "and" ? results.every(Boolean) : results.some(Boolean);
          (pass ? kept : other).push(item);
        }
        if (type === "filter") {
          if (kept.length > 0) this.hit(node.key, 0);
          if (other.length > 0) {
            this.hit(node.key, 1);
            // R4-1: "removed" is shown as taken; output 0 ("kept") is added by finishRun.
            step.outputsTaken.add(1);
          }
          return [kept];
        }
        return [kept, other];
      }
      case "switch": {
        const params = parsedParams<SwitchParams>(node);
        if (params === null) return [items];
        const outputs: Outputs = Array.from({ length: params.cases.length + (params.fallback ? 1 : 0) }, () => []);
        each((item, scope) => {
          const value = evaluateValue(params.value, scope).value;
          const index = switchIndex(value, params.cases, scope);
          if (index >= 0) outputs[index]!.push(item);
          else if (params.fallback) outputs[params.cases.length]!.push(item);
        });
        return outputs;
      }
      case "set": {
        const params = parsedParams<SetParams>(node);
        if (params === null) return [items];
        return [
          each((item, scope) => {
            const out: JsonObject = params.keepOtherFields ? cloneJson(item) : {};
            for (const field of params.fields) {
              const value = evaluateValue(field.value, scope).value;
              this.chargeValue(value);
              out[field.name] = value === undefined ? null : (value as JsonValue);
            }
            return out;
          }),
        ];
      }
      case "renameKeys": {
        const params = parsedParams<RenameKeysParams>(node);
        if (params === null) return [items];
        return [
          items.map((item) => {
            this.guard();
            const out = cloneJson(item);
            for (const key of params.keys) {
              const path = key.from.split(".");
              const value = readPathValue(out, path);
              if (value === undefined) continue;
              let parent: Resolved = out;
              for (const segment of path.slice(0, -1)) parent = readPathValue(parent, [segment]);
              const last = path[path.length - 1]!;
              if (parent !== null && typeof parent === "object" && !Array.isArray(parent)) delete parent[last];
              out[key.to] = value;
            }
            return out;
          }),
        ];
      }
      case "sort": {
        const params = parsedParams<SortParams>(node);
        if (params === null) return [items];
        const indexed = items.map((item, index) => ({ item, index }));
        indexed.sort((a, b) => {
          for (const key of params.by) {
            const path = key.field.split(".");
            const va = readPathValue(a.item, path);
            const vb = readPathValue(b.item, path);
            if (va === undefined && vb === undefined) continue;
            if (va === undefined) return 1;
            if (vb === undefined) return -1;
            const order = sortCompare(va, vb);
            if (order !== 0) return key.order === "asc" ? order : -order;
          }
          return a.index - b.index;
        });
        return [indexed.map((entry) => entry.item)];
      }
      case "limit": {
        const params = parsedParams<LimitParams>(node);
        if (params === null) return [items];
        return [params.keep === "first" ? items.slice(0, params.maxItems) : items.slice(-params.maxItems)];
      }
      case "removeDuplicates": {
        const params = parsedParams<RemoveDuplicatesParams>(node);
        if (params === null) return [items];
        const seen = new Set<string>();
        const out: JsonObject[] = [];
        for (const item of items) {
          this.guard();
          const key =
            params.fields.length === 0
              ? canonical(item)
              : canonical(params.fields.map((field) => readPathValue(item, field.split(".")) ?? null));
          if (seen.has(key)) continue;
          seen.add(key);
          out.push(item);
        }
        return [out];
      }
      case "splitOut": {
        const params = parsedParams<SplitOutParams>(node);
        if (params === null) return [items];
        const path = params.field.split(".");
        const out: JsonObject[] = [];
        for (const item of items) {
          this.guard();
          const value = readPathValue(item, path);
          if (!Array.isArray(value)) {
            return this.stopWithS3(step, `Expects a list in ${params.field}, but its value is ${describeValue(value)}.`);
          }
          const name = path[path.length - 1]!;
          for (const element of value) {
            out.push(
              element !== null && typeof element === "object" && !Array.isArray(element)
                ? cloneJson(element)
                : { [name]: element },
            );
            if (out.length > MAX_ITEMS_PER_CONNECTION) throw new LimitError();
          }
        }
        return [out];
      }
      case "aggregate": {
        const params = parsedParams<AggregateParams>(node);
        if (params === null) return [items];
        return [[{ [params.as]: items.map((item) => cloneJson(item)) }]];
      }
      case "dateTime": {
        const params = parsedParams<DateTimeParams>(node);
        if (params === null) return [items];
        const out: JsonObject[] = [];
        for (const [index, item] of items.entries()) {
          this.guard();
          const next = cloneJson(item);
          if (params.operation === "now") {
            next[params.as] = SIM_NOW;
          } else {
            const value = evaluateValue(params.value, this.scope(item, index)).value;
            // R4-3 (OQ-47): a missing value is already check S1; the case stops without a second error.
            if (value === undefined) {
              this.halted = true;
              return null;
            }
            const ms = parseDate(value);
            if (ms === null) {
              return this.stopWithS3(step, `Expects a date in ${writtenRef(params.value)}, but its value is not a date.`);
            }
            next[params.as] = formatDate(ms, params.format);
          }
          out.push(next);
        }
        return [out];
      }
      case "wait":
      case "noOp":
      case "merge":
        return [items];
      case "stopAndError":
        step.stopped = true;
        this.record.stopped = true;
        this.halted = true;
        return null;
      case "respondToWebhook":
        this.recordAction(node, step, items);
        return [items];
      default:
        if (!isTier2(node)) return [items];
        this.recordAction(node, step, items);
        return [this.fakeOutput(node, items)];
    }
  }

  private recordAction(node: FlowSpecNode, step: StepRecord, items: JsonObject[]): void {
    if (step.action === null && items.length > 0) step.action = buildAction(node, this.scope(items[0]!, 0));
    step.actionCount += items.length;
  }

  /** Tier-2 output: the fake responses (testing.md "Fake responses"). */
  private fakeOutput(node: FlowSpecNode, items: JsonObject[]): JsonObject[] {
    const mocks = (Object.hasOwn(this.testCase.mocks, node.key) ? this.testCase.mocks[node.key] : undefined) ?? [{}];
    const rows = mocks.map((mock) => asObject(mock as JsonValue));
    let page = [rows[0] ?? {}];
    if (isReadNode(node)) {
      const sql = shortType(node.nodeType) === "googleSheets" ? null : parsedParams<SqlParams>(node);
      const count = sql !== null && sql.operation === "select" ? Math.min(sql.limit, 2) : 2;
      page = rows.slice(0, count);
    }
    const sizes = page.map((row) => JSON.stringify(row).length);
    const out: JsonObject[] = [];
    for (let index = 0; index < items.length; index += 1) {
      this.guard();
      for (const [row, size] of page.map((row, at) => [row, sizes[at]!] as const)) {
        this.charge(size);
        out.push(cloneJson(row));
      }
    }
    return out;
  }
}

/**
 * Runs every case of `testSpec` on `spec`. A limit ends the run with
 * `error: "limit"`; an unexpected exception with `error: "internal"`. The
 * cases that ran (the last one possibly partial) are kept.
 */
export function simulate(spec: FlowSpec, testSpec: TestSpec, options: SimulateOptions = {}): SimulationResult {
  const branchHits = new Map<string, string[]>();
  const cases: CaseRecord[] = [];
  const deadline = options.deadline ?? (options.clock === undefined ? null : createDeadline(options.clock));
  let error: RunError | null = null;
  try {
    const model = buildModel(spec);
    for (const testCase of testSpec.cases) {
      const runner = new CaseRunner(model, testCase, testSpec.payloadFields, branchHits, deadline);
      cases.push(runner.record);
      runner.run();
    }
  } catch (caught) {
    error = caught instanceof LimitError ? "limit" : "internal";
  }
  return { error, cases, branchHits };
}

