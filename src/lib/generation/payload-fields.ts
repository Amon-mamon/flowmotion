import { FIELD_NAME_PATTERN, RESERVED_NAMES } from "@/lib/flowspec/values";
import { MAX_PAYLOAD_FIELDS, type PayloadField } from "@/schemas/test-run";

/**
 * P1 (contract section 11 "Phase 4", D-105): request field NAMES the app's
 * code reads, from the redacted snippets. Names only, never values. Pure,
 * runtime-neutral, linear time: no nested quantifiers, and the destructuring
 * capture is at most 500 characters. Patterns run in this order per file;
 * results keep first-seen order across files, deduped by (location, name),
 * at most 50.
 */

type Location = PayloadField["location"];

const IDENT = "[A-Za-z_][A-Za-z0-9_]*";
/** (a) `req.body.name` (also `request`, `ctx.request`, `event`). */
const DOT_ACCESS = new RegExp(`\\b(?:req|request|ctx\\.request|event)\\.(body|query|params)\\.(${IDENT})`, "g");
/** (b) `req.body["name"]` / `req.body['name']`. */
const BRACKET_ACCESS = new RegExp(
  `\\b(?:req|request|ctx\\.request|event)\\.(body|query|params)\\[(["'])(${IDENT})\\2\\]`,
  "g",
);
/** (c) `const { a, b: c, d = 1, ...rest } = [await] req.body` and `… = await req.json()`. */
const DESTRUCTURE = new RegExp(
  "\\b(?:const|let|var)\\s*\\{([^{}]{0,500})\\}\\s*=\\s*(?:await\\s+)?(?:(?:req|request|ctx\\.request)\\.(body|query|params)\\b|(?:req|request)\\.json\\(\\))",
  "g",
);
/** (d) Python: `request.json["name"]`, `request.args.get("name")`, `request.get_json()["name"]`. */
const PYTHON_ACCESS = new RegExp(
  `\\brequest\\.(json|form|args|get_json\\(\\))(?:\\[(["'])(${IDENT})\\2\\]|\\.get\\((["'])(${IDENT})\\4)`,
  "g",
);

function isFieldName(name: string): boolean {
  return FIELD_NAME_PATTERN.test(name) && !RESERVED_NAMES.has(name);
}

export function extractPayloadFields(snippets: readonly { path: string; text: string }[]): PayloadField[] {
  const out: PayloadField[] = [];
  const seen = new Set<string>();
  const add = (location: Location, name: string | undefined): void => {
    if (name === undefined || out.length >= MAX_PAYLOAD_FIELDS || !isFieldName(name)) return;
    const key = `${location}:${name}`;
    if (seen.has(key)) return;
    seen.add(key);
    out.push({ location, name });
  };

  for (const { text } of snippets) {
    if (out.length >= MAX_PAYLOAD_FIELDS) break;
    for (const match of text.matchAll(DOT_ACCESS)) add(match[1] as Location, match[2]);
    for (const match of text.matchAll(BRACKET_ACCESS)) add(match[1] as Location, match[3]);
    for (const match of text.matchAll(DESTRUCTURE)) {
      const location = (match[2] ?? "body") as Location;
      for (const entry of (match[1] ?? "").split(",")) {
        const trimmed = entry.trim();
        if (trimmed === "" || trimmed.startsWith("...")) continue;
        const cut = Math.min(...[":", "="].map((sep) => trimmed.indexOf(sep)).filter((index) => index >= 0), trimmed.length);
        add(location, trimmed.slice(0, cut).trim());
      }
    }
    for (const match of text.matchAll(PYTHON_ACCESS)) {
      const location: Location = match[1] === "args" ? "query" : "body";
      add(location, match[3] ?? match[5]);
    }
  }
  return out;
}
