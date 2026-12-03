// @vitest-environment node
import { describe, expect, it } from "vitest";

import { EXTRACTORS, extractSignals } from "@/lib/analysis/extractors";
import { extractDependencies } from "@/lib/analysis/extractors/dependency";
import { SIGNAL_KINDS } from "@/schemas/analysis";

const file = (path: string, value: unknown) => ({ path, text: typeof value === "string" ? value : JSON.stringify(value) });
const labels = (path: string, value: unknown) => extractDependencies(file(path, value)).map((s) => s.label);

describe("dependency extractor (contract 'Phase 3d' G2)", () => {
  it("reads the four dependency maps, keeps only SERVICE_PACKAGES, line null", () => {
    const signals = extractDependencies(
      file("package.json", {
        name: "app",
        dependencies: { next: "16.0.0", resend: "^4", pg: "^8" },
        devDependencies: { vitest: "5", "@slack/web-api": "7" },
        optionalDependencies: { "better-sqlite3": "11" },
        peerDependencies: { "@supabase/supabase-js": "2", react: "19" },
      }),
    );
    expect(signals.map((s) => s.label)).toEqual(["resend", "pg", "@slack/web-api", "better-sqlite3", "@supabase/supabase-js"]);
    for (const s of signals) expect(s).toMatchObject({ kind: "dependency", filePath: "package.json", line: null });
  });

  it("a map that is not a plain object is skipped; other maps still read", () => {
    expect(labels("package.json", { dependencies: ["resend"], devDependencies: { pg: "8" } })).toEqual(["pg"]);
    expect(labels("package.json", { dependencies: "resend", peerDependencies: null })).toEqual([]);
  });

  it("broken JSON, a non-object, or ordinary packages → no signals", () => {
    expect(labels("package.json", '{ "dependencies": { "resend": ')).toEqual([]);
    expect(labels("package.json", "[1,2]")).toEqual([]);
    expect(labels("package.json", "null")).toEqual([]);
    expect(labels("package.json", { dependencies: { lodash: "4", react: "19", "resend-extra": "1" } })).toEqual([]);
  });

  it("nested package.json is read; package.json.bak and other names are not", () => {
    expect(labels("apps/web/package.json", { dependencies: { stripe: "1", postmark: "4" } })).toEqual(["postmark"]);
    expect(labels("package.json.bak", { dependencies: { resend: "1" } })).toEqual([]);
    expect(labels("my-package.json", { dependencies: { resend: "1" } })).toEqual([]);
    expect(labels("composer.json", { require: { resend: "1" } })).toEqual([]);
  });

  it("inherited keys and __proto__ are not read", () => {
    expect(labels("package.json", '{"__proto__": {"dependencies": {"resend": "1"}}}')).toEqual([]);
  });

  it("is registered last and the kind is last in SIGNAL_KINDS; duplicates across maps dedupe", () => {
    expect(EXTRACTORS[EXTRACTORS.length - 1]).toBe(extractDependencies);
    expect(SIGNAL_KINDS[SIGNAL_KINDS.length - 1]).toBe("dependency");
    const all = extractSignals(file("package.json", { dependencies: { pg: "8" }, devDependencies: { pg: "8" } }));
    expect(all.filter((s) => s.kind === "dependency")).toHaveLength(1);
  });
});
