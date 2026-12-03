import { basename, MAX_MATCHES_PER_EXTRACTOR, notNull, signal, type ExtractorFile } from "@/lib/analysis/extractors/util";
import { isServicePackage } from "@/lib/services/detect";
import type { Signal } from "@/schemas/analysis";

/**
 * `dependency` signals (docs/contract.md section 11 "Phase 3d" G2, D-93):
 * service library names declared in a `package.json` (redacted text, as
 * every extractor). Only keys exactly in SERVICE_PACKAGES are kept, so
 * ordinary packages never reach the signal list. Label = the package name.
 */

const DEPENDENCY_MAPS = ["dependencies", "devDependencies", "optionalDependencies", "peerDependencies"] as const;

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export function extractDependencies(file: ExtractorFile): Signal[] {
  if (basename(file.path) !== "package.json") return [];
  let parsed: unknown;
  try {
    parsed = JSON.parse(file.text);
  } catch {
    return [];
  }
  if (!isPlainObject(parsed)) return [];
  const out: (Signal | null)[] = [];
  for (const map of DEPENDENCY_MAPS) {
    if (!Object.prototype.hasOwnProperty.call(parsed, map)) continue;
    const entries = parsed[map];
    if (!isPlainObject(entries)) continue;
    for (const name of Object.keys(entries)) {
      if (out.length >= MAX_MATCHES_PER_EXTRACTOR) break;
      if (isServicePackage(name)) out.push(signal("dependency", file, null, name));
    }
  }
  return out.filter(notNull);
}
