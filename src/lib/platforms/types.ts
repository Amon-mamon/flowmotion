import type { AllowedNodeType, CredentialName } from "@/lib/n8n-catalog/allowlist";
import type { BuildSetupGuideInput } from "@/lib/setup-guides/build";
import type { ValidateWorkflowResult } from "@/lib/validator";
import type { FlowExplanation, JsonValue, SetupChecklist } from "@/schemas/flow";
import type { FlowSpec } from "@/schemas/flowspec";
import type { LivePlatformId } from "@/schemas/platform";
import type { SetupGuide } from "@/schemas/services";

/**
 * Phase 5a (D-120, D-121; docs/contract.md section 11 "Phase 5a" P2): the
 * automation platform interface. Runtime-neutral (worker and server). Every
 * platform's step catalog is a subset of the 32 FlowSpec node types, so a
 * platform never widens what a flow may contain.
 */

export type TriggerKind = "webhook" | "schedule" | "manual";

export interface PlatformCapabilities {
  /** webhook ⇔ n8n-nodes-base.webhook in steps, schedule ⇔ scheduleTrigger, manual ⇔ manualTrigger. */
  triggers: readonly TriggerKind[];
  /** if, switch, or filter in steps. */
  branching: boolean;
  /** splitInBatches in steps. */
  loops: boolean;
  /** merge in steps. */
  merge: boolean;
  /** respondToWebhook in steps. */
  respondToCaller: boolean;
  /** 1..40; n8n 40. */
  maxSteps: number;
}

export type PlatformExport =
  | {
      fileAvailable: true;
      /** n8n ".n8n.json". */
      extension: string;
      /** n8n "application/json; charset=utf-8". */
      contentType: string;
      /** n8n: the 2-space pretty print with a trailing newline. */
      serialize(file: JsonValue): string;
    }
  | { fileAvailable: false };

export interface AutomationPlatform {
  id: LivePlatformId;
  /** PLATFORM_LABELS[id]. */
  label: string;
  /** A subset of the 32 FlowSpec node types, ALLOWED_NODE_TYPES order. */
  steps: readonly AllowedNodeType[];
  /** The credentials of its steps' profiles, CREDENTIAL_NAMES order. */
  credentials: readonly CredentialName[];
  /** Must equal capabilitiesOf(steps, maxSteps). */
  capabilities: PlatformCapabilities;
  /** Analysis prompt fragments (P3). Fixed text written by us. */
  analysis: { systemLine: string; rules: readonly string[] };
  /** Generation prompt fragments (P4). Fixed text written by us. */
  generation: { systemLine: string; nodeReference: string; rules: readonly string[] };
  /** Throws the platform's compile error (n8n: CompileError). */
  compile(spec: FlowSpec): { file: JsonValue; checklist: SetupChecklist };
  /** `checklist` is the stored value as read (validated by the check itself, as validateWorkflow does). */
  validate(file: JsonValue, checklist: unknown): ValidateWorkflowResult;
  /** Throws ExportNotSafeError. */
  assertExportSafe(file: JsonValue): void;
  explain(spec: FlowSpec, checklist: SetupChecklist): FlowExplanation;
  buildSetupGuide(input: BuildSetupGuideInput): SetupGuide;
  versions: { platformVersion: string; catalogVersion: string };
  export: PlatformExport;
  // importVerified is deliberately NOT here: it reads a file under tests/ and
  // stays imported only by src/server/flows/view.ts (R3a-9).
}
