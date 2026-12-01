import { NODE_TYPE_PREFIX } from "@/lib/n8n-catalog/allowlist";
import type { FlowSizeInfo } from "@/schemas/flow";
import type { FlowSpec } from "@/schemas/flowspec";

/**
 * `flowSize(spec)` (docs/contract.md section 7 "Flow size", D-73): computed
 * from the FlowSpec by code, never by a model. Pure and deterministic.
 * Imported only by src/server/flows/view.ts and data.ts (and tests).
 */

const HTTP_REQUEST = `${NODE_TYPE_PREFIX}httpRequest`;
const BRANCH_TYPES: ReadonlySet<string> = new Set(
  ["if", "switch", "splitInBatches"].map((name) => `${NODE_TYPE_PREFIX}${name}`),
);

export function flowSize(spec: Pick<FlowSpec, "nodes" | "requiredCredentials">): FlowSizeInfo {
  const steps = spec.nodes.length;
  const credentialTypes = new Set(spec.requiredCredentials.map((credential) => credential.type));
  const usesOwnApi = spec.nodes.some((node) => node.nodeType === HTTP_REQUEST);
  const services = credentialTypes.size + (usesOwnApi ? 1 : 0);
  const branchPoints = spec.nodes.filter((node) => BRANCH_TYPES.has(node.nodeType)).length;
  const level =
    steps >= 8 || services >= 3 || branchPoints >= 2
      ? "advanced"
      : steps >= 4 || services === 2 || branchPoints === 1
        ? "standard"
        : "quick";
  return { level, steps, services, branchPoints };
}
