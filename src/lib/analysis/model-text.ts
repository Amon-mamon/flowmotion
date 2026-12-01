import { scan } from "@/lib/security/secret-scanner";

/**
 * Secret scan of model text (D-80, contract section 11 "Phase 3c review
 * fixes" B4). Runtime-neutral. Returns only a boolean: the value is never
 * returned, logged or stored.
 *
 * The scanner runs on `s` as code text (`model-text.txt`) and as config text
 * (`model-text.yml`, so the unquoted `NAME=VALUE` / `NAME: VALUE` detectors
 * run). Those detectors are anchored at the start of a line, and model text is
 * usually one sentence ("Set STRIPE_SECRET=… in n8n"), so the config scan also
 * runs on a copy where the whitespace before each `NAME=` / `NAME:` starts a
 * new line (OQ-41). A finding from any scan counts.
 */
const CODE_PATH = "model-text.txt";
const CONFIG_PATH = "model-text.yml";

/** Whitespace followed by an assignment name (same name shape as the scanner's unquoted rule). */
const BEFORE_ASSIGNMENT = /[ \t]+(?=(?:export[ \t]+)?[A-Za-z_][A-Za-z0-9_.-]{0,63}[ \t]*[:=])/g;

export function scanModelText(s: string): boolean {
  if (scan(CODE_PATH, s).findings.length > 0) return true;
  if (scan(CONFIG_PATH, s).findings.length > 0) return true;
  const split = s.replace(BEFORE_ASSIGNMENT, "\n");
  return split !== s && scan(CONFIG_PATH, split).findings.length > 0;
}
