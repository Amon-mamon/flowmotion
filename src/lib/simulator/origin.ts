import type { PathSegment, Ref } from "./evaluate";
import { PASS_THROUGH, parsedParams, shortType, type FlowModel } from "./model";
import type { RenameKeysParams, SetParams, SplitOutParams, AggregateParams, DateTimeParams } from "./params";

/**
 * Origin tracing (docs/testing.md "Sample data" 1): where a demanded path
 * comes from. A fillable origin is the trigger item (only `body`, `query`,
 * `params`, `headers` of a webhook, at least two segments) or the output of
 * a tier-2 node. Pure.
 */

export type Origin = { kind: "trigger"; path: PathSegment[] } | { kind: "node"; key: string; path: PathSegment[] };

const FILLABLE_WEBHOOK_ROOTS: ReadonlySet<string> = new Set(["body", "query", "params", "headers"]);
const MAX_TRACE_STEPS = 2000;

const splitPath = (fieldPath: string): PathSegment[] => fieldPath.split(".");

const pathKey = (path: readonly PathSegment[]): string => JSON.stringify(path);

class Tracer {
  private steps = 0;
  private readonly seen = new Set<string>();
  readonly out: Origin[] = [];

  constructor(private readonly model: FlowModel) {}

  /** `path` read on the items arriving at `key`'s input `input`. */
  input(key: string, input: number, path: PathSegment[]): void {
    for (const edge of this.model.incomingForward.get(key) ?? []) {
      if (edge.input === input) this.output(edge.from, path);
    }
  }

  /** `path` read on `key`'s output. */
  output(key: string, path: PathSegment[]): void {
    this.steps += 1;
    if (this.steps > MAX_TRACE_STEPS) return;
    const seenKey = `${key}|${pathKey(path)}`;
    if (this.seen.has(seenKey)) return;
    this.seen.add(seenKey);
    const node = this.model.byKey.get(key);
    if (node === undefined) return;
    const type = shortType(node.nodeType);
    const head = path[0];
    if (type === "webhook") {
      if (typeof head === "string" && FILLABLE_WEBHOOK_ROOTS.has(head) && path.length >= 2) {
        this.out.push({ kind: "trigger", path });
      }
      return;
    }
    if (type === "manualTrigger" || type === "scheduleTrigger" || type === "stopAndError") return;
    if (PASS_THROUGH.has(type)) {
      this.input(key, 0, path);
      if (type === "merge") this.input(key, 1, path);
      return;
    }
    if (type === "set") {
      const params = parsedParams<SetParams>(node);
      if (params === null) return;
      if (params.fields.some((field) => field.name === head)) return;
      if (params.keepOtherFields) this.input(key, 0, path);
      return;
    }
    if (type === "dateTime") {
      const params = parsedParams<DateTimeParams>(node);
      if (params === null || params.as === head) return;
      this.input(key, 0, path);
      return;
    }
    if (type === "renameKeys") {
      const params = parsedParams<RenameKeysParams>(node);
      if (params === null) return;
      const renamed = params.keys.find((item) => item.to === head);
      if (renamed !== undefined) {
        this.input(key, 0, [...splitPath(renamed.from), ...path.slice(1)]);
        return;
      }
      // A path at (or inside) a renamed `from` no longer exists.
      const startsWith = (prefix: PathSegment[]) => prefix.every((segment, index) => path[index] === segment);
      if (params.keys.some((item) => startsWith(splitPath(item.from)))) return;
      this.input(key, 0, path);
      return;
    }
    if (type === "splitOut") {
      const params = parsedParams<SplitOutParams>(node);
      if (params === null) return;
      this.input(key, 0, [...splitPath(params.field), 0, ...path]);
      return;
    }
    if (type === "aggregate") {
      const params = parsedParams<AggregateParams>(node);
      if (params === null) return;
      if (head === params.as && typeof path[1] === "number") this.input(key, 0, path.slice(2));
      return;
    }
    // Every other node is tier 2: its fake response holds the path.
    this.out.push({ kind: "node", key, path });
  }
}

/** Origins of a reference read in node `key` (empty = not fillable). */
export function traceRef(model: FlowModel, key: string, ref: Ref): Origin[] {
  const tracer = new Tracer(model);
  if (ref.node === null) {
    tracer.input(key, 0, [...ref.path]);
  } else {
    const source = model.byLabel.get(ref.node);
    if (source !== undefined) tracer.output(source.key, [...ref.path]);
  }
  return tracer.out;
}

/** Origins of a path read on the input of node `key` (used for `splitOut` fields). */
export function traceInputPath(model: FlowModel, key: string, path: PathSegment[]): Origin[] {
  const tracer = new Tracer(model);
  tracer.input(key, 0, path);
  return tracer.out;
}

/** True when a `$json` reference of `key` reaches the webhook trigger through pass-through nodes only. */
export function inputIsWebhookPassThrough(model: FlowModel, key: string): boolean {
  const seen = new Set<string>();
  const stack = [key];
  let foundWebhook = false;
  while (stack.length > 0) {
    const current = stack.pop() as string;
    for (const edge of model.incomingForward.get(current) ?? []) {
      const from = model.byKey.get(edge.from);
      if (from === undefined || seen.has(from.key)) continue;
      seen.add(from.key);
      const type = shortType(from.nodeType);
      if (type === "webhook") {
        foundWebhook = true;
        continue;
      }
      if (!PASS_THROUGH.has(type)) return false;
      stack.push(from.key);
    }
  }
  return foundWebhook;
}
