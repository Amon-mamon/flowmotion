import { CREDENTIAL_NAMES, isCredentialName, type CredentialName } from "@/lib/n8n-catalog/allowlist";
import { nodeProfile } from "@/lib/n8n-catalog/profiles";
import type { DetectedService, ServiceReadiness } from "@/schemas/services";

/**
 * Readiness (docs/contract.md section 11 "Phase 3d" G3, D-94): computed by
 * our code, never by the model. Pure and runtime-neutral.
 */

export type CredentialClass = "usesExisting" | "extraSetup" | "newServices";

export function classifyCredential(c: CredentialName, detected: readonly DetectedService[]): CredentialClass {
  const found = detected.find((service) => service.credential === c);
  if (found !== undefined) {
    if (c === "Google" || !found.pasteReady) return "extraSetup";
    return "usesExisting";
  }
  // The user's code is on GitHub, so they have an account; n8n needs a token.
  if (c === "GitHub") return "extraSetup";
  return "newServices";
}

export function computeReadiness(
  required: readonly CredentialName[],
  detected: readonly DetectedService[],
): ServiceReadiness {
  const wanted = new Set<CredentialName>(required);
  const lists: Record<CredentialClass, CredentialName[]> = { usesExisting: [], extraSetup: [], newServices: [] };
  for (const credential of CREDENTIAL_NAMES) {
    if (!wanted.has(credential)) continue;
    lists[classifyCredential(credential, detected)].push(credential);
  }
  return {
    level: lists.extraSetup.length === 0 && lists.newServices.length === 0 ? "ready" : "needs_setup",
    usesExisting: lists.usesExisting,
    extraSetup: lists.extraSetup,
    newServices: lists.newServices,
  };
}

/** Credentials of the given node types from their profiles (`httpRequest` and core nodes have none). */
export function credentialsForNodeTypes(types: readonly string[]): CredentialName[] {
  const out: CredentialName[] = [];
  for (const type of types) {
    const credential = nodeProfile(type)?.credential ?? null;
    if (credential !== null && !out.includes(credential)) out.push(credential);
  }
  return out;
}

/**
 * A recommendation's required credentials: the credentials of its
 * `node_types` plus the valid entries of `required_credentials`. The model's
 * list alone is never trusted.
 */
export function recommendationCredentials(
  nodeTypes: readonly string[],
  requiredCredentials: readonly string[],
): CredentialName[] {
  const out = credentialsForNodeTypes(nodeTypes);
  for (const name of requiredCredentials) {
    if (isCredentialName(name) && !out.includes(name)) out.push(name);
  }
  return out;
}

export function recommendationReadiness(
  nodeTypes: readonly string[],
  requiredCredentials: readonly string[],
  detected: readonly DetectedService[],
): ServiceReadiness {
  return computeReadiness(recommendationCredentials(nodeTypes, requiredCredentials), detected);
}
