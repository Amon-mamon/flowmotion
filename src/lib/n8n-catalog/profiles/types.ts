import type { z } from "zod";

import { capText, paramRefs, refList } from "@/lib/explain/text";
import type { AllowedNodeType, CredentialName } from "@/lib/n8n-catalog/allowlist";
import { NODE_TYPE_PREFIX } from "@/lib/n8n-catalog/allowlist";
import type { Value } from "@/lib/flowspec/values";
import type { JsonValue } from "@/schemas/flow";

/**
 * Node profiles (docs/node-catalog.md, D-38): one per allowed node. Each holds
 * the strict schema for the node's FlowSpec params and the function that turns
 * them into n8n parameters for the pinned `typeVersion`. Flow Motion supports
 * one small, fixed set of operations per node. Runtime-neutral.
 *
 * `toParameters` never adds the `=` expression prefix: the compiler does, on
 * every emitted string that contains `{{` (contract section 8).
 */

export type N8nParameters = Record<string, JsonValue>;

/** What a node does outside n8n (D-75). */
export type NodeEffectKind = "readsData" | "sendsMessages" | "writesData" | "callsExternal" | "repliesToCaller";

/**
 * Plain-language explanation of one node (docs/node-catalog.md
 * "Plain-language explanations", D-75). Built by code from validated params,
 * never by a model; changes no compiled output.
 */
export interface NodeExplanation {
  text: string;
  effect: { kind: NodeEffectKind; target: string } | null;
  placeholders: { token: string; role: string }[];
}

export interface NodeProfileDefinition<P> {
  /** Short node name, for example "slack". */
  name: string;
  tier: 1 | 2;
  /** Must equal the generated catalog's (consistency test). */
  typeVersion: number;
  isTrigger: boolean;
  inputs: number;
  outputs: (params: P) => number;
  /** length = outputs; "" when unnamed. */
  outputLabels: (params: P) => string[];
  credential: CredentialName | null;
  paramsSchema: z.ZodType<P>;
  toParameters: (params: P) => N8nParameters;
  /** Plain-language explanation (Phase 3c, D-75). */
  explain: (params: P) => NodeExplanation;
  /** One short text block for the model. */
  promptReference: string;
}

/**
 * A profile with its params type erased, so all 32 fit one index. The
 * functions parse `params` with `paramsSchema` first and throw a ZodError when
 * they do not match; callers check `paramsSchema.safeParse` before.
 */
export interface NodeProfile {
  type: AllowedNodeType;
  tier: 1 | 2;
  typeVersion: number;
  isTrigger: boolean;
  inputs: number;
  outputs: (params: unknown) => number;
  outputLabels: (params: unknown) => string[];
  credential: CredentialName | null;
  paramsSchema: z.ZodType;
  toParameters: (params: unknown) => N8nParameters;
  explain: (params: unknown) => NodeExplanation;
  promptReference: string;
}

/** DTO caps (contract section 6): text ≤ 1,000 characters, effect target ≤ 200. */
export const EXPLAIN_TEXT_MAX = 1000;
export const EFFECT_TARGET_MAX = 200;

/** Effect kinds whose node sentence gets the fields clause (D-81). */
const FIELDS_CLAUSE_KINDS: ReadonlySet<NodeEffectKind> = new Set(["sendsMessages", "writesData", "callsExternal"]);

/**
 * Adds the fields clause (D-81: " It uses the fields <LF(refs)>." for a node
 * that sends, writes or calls, refs taken from the full params, never a
 * preview), then applies the caps (D-78) to the whole sentence and target.
 */
function finishExplanation(explanation: NodeExplanation, params: unknown): NodeExplanation {
  let text = explanation.text;
  if (explanation.effect !== null && FIELDS_CLAUSE_KINDS.has(explanation.effect.kind)) {
    const refs = paramRefs(params);
    if (refs.length > 0) text += ` It uses the fields ${refList(refs)}.`;
  }
  return {
    text: capText(text, EXPLAIN_TEXT_MAX),
    effect:
      explanation.effect === null
        ? null
        : { kind: explanation.effect.kind, target: capText(explanation.effect.target, EFFECT_TARGET_MAX) },
    placeholders: explanation.placeholders,
  };
}

export function defineProfile<P>(definition: NodeProfileDefinition<P>): NodeProfile {
  return {
    type: `${NODE_TYPE_PREFIX}${definition.name}` as AllowedNodeType,
    tier: definition.tier,
    typeVersion: definition.typeVersion,
    isTrigger: definition.isTrigger,
    inputs: definition.inputs,
    outputs: (params) => definition.outputs(definition.paramsSchema.parse(params)),
    outputLabels: (params) => definition.outputLabels(definition.paramsSchema.parse(params)),
    credential: definition.credential,
    paramsSchema: definition.paramsSchema,
    toParameters: (params) => definition.toParameters(definition.paramsSchema.parse(params)),
    explain: (params) => {
      const parsed = definition.paramsSchema.parse(params);
      return finishExplanation(definition.explain(parsed), parsed);
    },
    promptReference: definition.promptReference,
  };
}

export const one = (): number => 1;

/** An explanation with no effect and no placeholders. */
export function plain(text: string): NodeExplanation {
  return { text, effect: null, placeholders: [] };
}
export const unnamed = (): string[] => [""];

/** n8n string fields take text; numbers and booleans are written out. */
export function asString(value: Value): string {
  return typeof value === "string" ? value : String(value);
}

/** An n8n resource locator holding a fixed value. */
export function locator(mode: "id" | "name", value: string): N8nParameters {
  return { __rl: true, mode, value };
}

/**
 * A 128-bit FNV-1a style hash of `seed`, formatted like a UUID. Deterministic
 * and synchronous (no Web Crypto needed), so compiled output is byte-stable.
 * Not a security primitive: it only makes stable, well-formed ids.
 */
export function stableId(seed: string): string {
  let hex = "";
  for (let round = 0; round < 4; round += 1) {
    let hash = 0x811c9dc5 ^ (round * 0x9e3779b1);
    const salted = `${round}:${seed}`;
    for (let index = 0; index < salted.length; index += 1) {
      hash ^= salted.charCodeAt(index);
      hash = Math.imul(hash, 0x01000193);
    }
    hex += (hash >>> 0).toString(16).padStart(8, "0");
  }
  const variant = ((Number.parseInt(hex.charAt(16), 16) & 0x3) | 0x8).toString(16);
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-4${hex.slice(13, 16)}-${variant}${hex.slice(17, 20)}-${hex.slice(20, 32)}`;
}
