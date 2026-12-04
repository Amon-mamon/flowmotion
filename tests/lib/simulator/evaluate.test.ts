import { describe, expect, it } from "vitest";

import { compareValues, evaluateValue, parseText, readPathValue, type EvalScope } from "@/lib/simulator/evaluate";

/** Evaluator tests (contract section 11 "Phase 4" B9): every grammar production, own properties, text joining. */

const scope = (json: unknown, nodes: Record<string, unknown> = {}): EvalScope => ({
  json: json as EvalScope["json"],
  node: (label) => (Object.hasOwn(nodes, label) ? (nodes[label] as EvalScope["json"]) : undefined),
});
const value = (text: unknown, json: unknown = {}, nodes: Record<string, unknown> = {}) =>
  evaluateValue(text, scope(json, nodes)).value;

describe("simulator evaluator", () => {
  it("ref: $json with .name, [\"name\"], ['name'] and [integer] segments", () => {
    const json = { a: { b: [{ c: 1 }, { c: 2 }] }, "x y": 3, k: "v" };
    expect(value("{{ $json.a.b[1].c }}", json)).toBe(2);
    expect(value('{{ $json["x y"] }}', json)).toBe(3);
    expect(value("{{ $json['k'] }}", json)).toBe("v");
    expect(value("{{ $json.a.b[5] }}", json)).toBeUndefined();
  });

  it('ref: $node["label"].json path reads that node\'s output; a node that has not run is missing', () => {
    expect(value('{{ $node["Webhook"].json.body.id }}', {}, { Webhook: { body: { id: "x" } } })).toBe("x");
    const evaluated = evaluateValue('{{ $node["Other"].json.id }}', scope({}));
    expect(evaluated.value).toBeUndefined();
    expect(evaluated.missing.map((ref) => ref.text)).toEqual(['$node["Other"].json.id']);
  });

  it("literals: strings, numbers, true, false, null inside a comparison", () => {
    expect(value('{{ $json.a == "x" }}', { a: "x" })).toBe(true);
    expect(value("{{ $json.a == 'x' }}", { a: "y" })).toBe(false);
    expect(value("{{ $json.n == -1.5 }}", { n: -1.5 })).toBe(true);
    expect(value("{{ $json.b == true }}", { b: true })).toBe(true);
    expect(value("{{ $json.b == false }}", { b: true })).toBe(false);
    expect(value("{{ $json.z == null }}", {})).toBe(true);
    expect(value('{{ "x" == $json.a }}', { a: "x" })).toBe(true);
  });

  it("comparators == != > >= < <= with the subset's type rules", () => {
    expect(compareValues(1, "==", "1")).toBe(true);
    expect(compareValues("1.0", "==", 1)).toBe(true);
    expect(compareValues("a", "==", 1)).toBe(false);
    expect(compareValues(null, "==", undefined)).toBe(true);
    expect(compareValues(true, "==", "true")).toBe(false);
    expect(compareValues(1, "!=", 2)).toBe(true);
    expect(compareValues(2, ">", 1)).toBe(true);
    expect(compareValues(2, ">=", 2)).toBe(true);
    expect(compareValues("a", "<", "b")).toBe(true);
    expect(compareValues("a", "<=", "a")).toBe(true);
    expect(compareValues("2", ">", 1)).toBe(false); // > only on two numbers or two texts
    expect(compareValues({}, "==", {})).toBe(false);
  });

  it("own properties only: $json[\"toString\"] and inherited names are undefined", () => {
    expect(value('{{ $json["toString"] }}', {})).toBeUndefined();
    expect(value("{{ $json.hasOwnProperty }}", {})).toBeUndefined();
    expect(readPathValue({ a: [1] }, ["a", "length"])).toBeUndefined();
    expect(readPathValue("text", ["length"])).toBeUndefined();
  });

  it("text joining: one {{ }} gives the raw value; otherwise parts join as text", () => {
    expect(value("{{ $json.n }}", { n: 5 })).toBe(5);
    expect(value("{{ $json.o }}", { o: { a: 1 } })).toEqual({ a: 1 });
    expect(value("n={{ $json.n }}", { n: 5 })).toBe("n=5");
    expect(value("[{{ $json.missing }}]", {})).toBe("[]");
    expect(value("[{{ $json.z }}]", { z: null })).toBe("[]");
    expect(value("o={{ $json.o }} l={{ $json.l }}", { o: { a: 1 }, l: [1, 2] })).toBe('o={"a":1} l=[1,2]');
    expect(value("plain text", {})).toBe("plain text");
    expect(value(42, {})).toBe(42);
    expect(value(true, {})).toBe(true);
  });

  it("a text outside the grammar is not evaluated (null template)", () => {
    expect(parseText("{{ $env.A }}")).toBeNull();
    expect(parseText("{{ $json.a.b() }}")).toBeNull();
    expect(value("{{ 1 + 1 }}", {})).toBe("{{ 1 + 1 }}");
  });

  it("missing references are reported once per occurrence, with the text as written", () => {
    const evaluated = evaluateValue("{{ $json.start_date }} and {{ $json.body.x }}", scope({ body: { x: 1 } }));
    expect(evaluated.missing.map((ref) => ref.text)).toEqual(["$json.start_date"]);
  });

  it("a 200 KB adversarial input parses and evaluates well under 1 s", () => {
    const big = `${"{{ $json.a }} ".repeat(14_000)}${"{".repeat(10_000)}`;
    expect(big.length).toBeGreaterThan(200_000);
    const start = performance.now();
    evaluateValue(big, scope({ a: 1 }));
    const many = "a{{ $json.x.y.z.w.v.u }}".repeat(9000);
    evaluateValue(many, scope({}));
    expect(performance.now() - start).toBeLessThan(1000);
  });
});
