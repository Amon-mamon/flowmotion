import "server-only";

import { layoutFlow } from "@/lib/compiler/layout";
import { flowSize } from "@/lib/explain/size";
import { normalizeEdges } from "@/lib/flowspec/graph";
import { importVerified } from "@/lib/n8n-catalog/import-verified";
import { nodeProfile } from "@/lib/n8n-catalog/profiles";
import { resolvePlatform, type AutomationPlatform } from "@/lib/platforms";
import { computeReadiness } from "@/lib/services/readiness";
import { toIso } from "@/server/db-rows";
import { parseJobErrorCode, type FlowDetailRow, type FlowLinks } from "@/server/flows/data";
import { logServerInfo } from "@/server/log";
import {
  flowExplanationSchema,
  flowSizeInfoSchema,
  setupChecklistSchema,
  type FlowDetail,
  type FlowEdgeView,
  type FlowExplanation,
  type FlowNodeView,
  type FlowSizeInfo,
  type SetupChecklist,
} from "@/schemas/flow";
import type { TestRunSummary } from "@/schemas/test-run";
import { flowSpecSchema, type FlowSpec } from "@/schemas/flowspec";
import { platformIdSchema, type PlatformId } from "@/schemas/platform";
import {
  serviceReadinessSchema,
  setupGuideSchema,
  type DetectedService,
  type ServiceReadiness,
  type SetupGuide,
} from "@/schemas/services";

/**
 * Builds the `FlowDetail` DTO for `GET /api/flows/:id` (contract section 6).
 * Nodes, edges and positions are derived at read time from the stored
 * `flow_spec` with the node profiles and the compiler's layout function, so
 * the canvas and the export agree. The raw `flow_spec`, `tests` and
 * `n8n_json` are never in the DTO. This is the only module that imports
 * `importVerified` (R3a-9).
 */

interface Drawn {
  nodes: FlowNodeView[];
  edges: FlowEdgeView[];
}

/** Nodes and edges for the canvas, or null when the stored spec cannot be drawn. */
export function drawFlowSpec(spec: FlowSpec): Drawn | null {
  const positions = layoutFlow(spec.nodes, spec.edges);
  const nodes: FlowNodeView[] = [];
  for (const node of spec.nodes) {
    const profile = nodeProfile(node.nodeType);
    if (profile === undefined || !profile.paramsSchema.safeParse(node.params).success) return null;
    const position = positions.get(node.key) ?? { x: 0, y: 0 };
    nodes.push({
      key: node.key,
      label: node.label,
      nodeType: node.nodeType,
      tier: profile.tier,
      isTrigger: profile.isTrigger,
      params: node.params,
      credential: profile.credential,
      sourceFiles: node.sourceFiles ?? [],
      notes: node.notes ?? null,
      position: { x: position.x, y: position.y },
      inputs: profile.inputs,
      outputs: profile.outputs(node.params),
      outputLabels: profile.outputLabels(node.params),
    });
  }
  const edges: FlowEdgeView[] = normalizeEdges(spec.edges).map((edge) => ({
    id: `${edge.from}:${edge.output}->${edge.to}:${edge.input}`,
    from: edge.from,
    to: edge.to,
    output: edge.output,
    input: edge.input,
  }));
  return { nodes, edges };
}

/**
 * Phase 3d (D-94, D-96): readiness from `flow_spec.requiredCredentials` and
 * the setup guide, both parsed with their schemas. Any failure (never
 * expected) logs SETUP_GUIDE_UNREADABLE by id and returns both null; the rest
 * of the page still works.
 */
function buildServicesView(
  platform: AutomationPlatform,
  flowId: string,
  spec: FlowSpec,
  checklist: SetupChecklist,
  explanation: FlowExplanation,
  detected: readonly DetectedService[],
): { readiness: ServiceReadiness | null; setupGuide: SetupGuide | null } {
  try {
    const readiness = serviceReadinessSchema.safeParse(
      computeReadiness(
        spec.requiredCredentials.map((credential) => credential.type),
        detected,
      ),
    );
    const guide = setupGuideSchema.safeParse(platform.buildSetupGuide({ flowId, spec, checklist, explanation, detected }));
    if (readiness.success && guide.success) return { readiness: readiness.data, setupGuide: guide.data };
  } catch {
    // Falls through to the logged fallback.
  }
  logServerInfo("flows.view", { flowId, code: "SETUP_GUIDE_UNREADABLE" });
  return { readiness: null, setupGuide: null };
}

export function buildFlowDetail(
  row: FlowDetailRow,
  links: FlowLinks,
  detected: readonly DetectedService[] = [],
  latestTestRun: TestRunSummary | null = null,
): FlowDetail {
  // Phase 5a (D-118, D-120): the flow's platform; unknown or not live → the
  // checklist-derived fields are built like STORED_FLOW_UNREADABLE.
  const platform = resolvePlatform(row.platform);
  const parsedPlatform = platformIdSchema.safeParse(row.platform);
  // A value outside the four ids cannot pass the database check; "n8n" only keeps the DTO parseable.
  const platformId: PlatformId = parsedPlatform.success ? parsedPlatform.data : "n8n";
  const parsedSpec = row.flow_spec === null ? null : flowSpecSchema.safeParse(row.flow_spec);
  const spec = parsedSpec?.success === true ? parsedSpec.data : null;
  let drawn: Drawn | null = null;
  let checklist: SetupChecklist | null = null;
  let size: FlowSizeInfo | null = null;
  let explanation: FlowExplanation | null = null;
  if (row.status === "ready") {
    const parsedChecklist = setupChecklistSchema.safeParse(row.setup_checklist);
    drawn = spec === null ? null : drawFlowSpec(spec);
    checklist = parsedChecklist.success ? parsedChecklist.data : null;
    if (platform !== null && spec !== null && drawn !== null && checklist !== null) {
      // Phase 3c (D-73, D-75): built by code at read time, never by the model.
      // The caps are applied by code (D-78); the result is still parsed here
      // so the client can never receive an explanation its schema rejects.
      try {
        const builtExplanation = flowExplanationSchema.safeParse(platform.explain(spec, checklist));
        const builtSize = flowSizeInfoSchema.safeParse(flowSize(spec));
        explanation = builtExplanation.success ? builtExplanation.data : null;
        size = builtSize.success ? builtSize.data : null;
      } catch {
        explanation = null;
      }
    }
    if (drawn === null || checklist === null || explanation === null || size === null) {
      // Never expected for a `ready` flow; logged by id only.
      logServerInfo("flows.view", { flowId: row.id, code: "STORED_FLOW_UNREADABLE" });
      drawn = null;
      checklist = null;
      size = null;
      explanation = null;
    }
  }
  const services =
    platform !== null && spec !== null && checklist !== null && explanation !== null
      ? buildServicesView(platform, row.id, spec, checklist, explanation, detected)
      : { readiness: null, setupGuide: null };
  return {
    id: row.id,
    recommendationId: row.recommendation_id,
    analysisId: links.analysisId,
    projectId: links.projectId,
    repoFullName: links.repoFullName,
    name: row.name,
    description: spec?.description ?? null,
    status: row.status,
    errorCode: parseJobErrorCode(row.error_code),
    n8nVersion: row.n8n_version,
    catalogVersion: row.catalog_version,
    // R3a-9: n8n only; importVerified stays outside the platform interface.
    importVerified: platformId === "n8n" && platform !== null ? importVerified() : false,
    nodes: drawn?.nodes ?? [],
    edges: drawn?.edges ?? [],
    checklist,
    // Phase 4 (D-108): the extended summary of the newest run; null when there is none.
    latestTestRun,
    createdAt: toIso(row.created_at),
    category: links.category,
    size,
    explanation,
    readiness: services.readiness,
    setupGuide: services.setupGuide,
    platform: platformId,
  };
}
