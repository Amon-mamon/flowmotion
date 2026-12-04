import { readdirSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { describe, expect, it } from "vitest";

/**
 * Source test (contract section 11 "Phase 4" B9, security.md "Test engine"):
 * nothing in the simulator can execute code, build a pattern from data, call
 * out, or read a clock. And it imports only the allowed layers (P2).
 */

const DIR = resolve(process.cwd(), "src", "lib", "simulator");
const FILES = readdirSync(DIR).filter((file) => file.endsWith(".ts"));
const FORBIDDEN = ["eval(", "Function(", "import(", "new RegExp(", "Date.now", "Math.random", "fetch", "setTimeout", "setInterval"];
const ALLOWED_IMPORTS = [/^@\/schemas\//, /^@\/lib\/flowspec\//, /^@\/lib\/n8n-catalog\//, /^@\/lib\/security\//, /^\.\//];

describe("simulator source", () => {
  it("has the expected modules", () => {
    expect(FILES).toEqual(expect.arrayContaining(["index.ts", "evaluate.ts", "run.ts", "test-spec.ts", "result.ts", "version.ts"]));
  });

  it.each(FILES)("%s contains no forbidden call", (file) => {
    const text = readFileSync(resolve(DIR, file), "utf8");
    for (const token of FORBIDDEN) expect(text.includes(token), `${file} contains ${token}`).toBe(false);
  });

  it.each(FILES)("%s imports only schemas, flowspec, the catalog profiles, security, and itself", (file) => {
    const text = readFileSync(resolve(DIR, file), "utf8");
    const imports = [...text.matchAll(/from "([^"]+)"/g)].map((match) => match[1]!);
    for (const path of imports) {
      expect(ALLOWED_IMPORTS.some((pattern) => pattern.test(path)), `${file} imports ${path}`).toBe(true);
    }
  });

  it("is imported only by the generation job, the server, the test route, and tests", () => {
    const root = resolve(process.cwd(), "src");
    const offenders: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        const path = resolve(dir, entry.name);
        if (entry.isDirectory()) walk(path);
        else if (/\.(ts|tsx)$/.test(entry.name) && readFileSync(path, "utf8").includes('"@/lib/simulator')) {
          const rel = path.slice(root.length + 1);
          const allowed =
            rel.startsWith("lib/simulator/") ||
            rel.startsWith("lib/jobs/") ||
            rel.startsWith("server/") ||
            rel.startsWith("app/api/flows/[id]/test/");
          if (!allowed) offenders.push(rel);
        }
      }
    };
    walk(root);
    expect(offenders).toEqual([]);
  });
});
