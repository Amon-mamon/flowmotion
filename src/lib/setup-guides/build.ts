import { describeCron } from "@/lib/explain/cron";
import { capText } from "@/lib/explain/text";
import { NODE_TYPE_PREFIX } from "@/lib/n8n-catalog/allowlist";
import { nodeProfile } from "@/lib/n8n-catalog/profiles";
import { classifyCredential, type CredentialClass } from "@/lib/services/readiness";
import type { FlowExplanation, SetupChecklist } from "@/schemas/flow";
import type { FlowSpec, FlowSpecNode } from "@/schemas/flowspec";
import type {
  DetectedService,
  SetupGuide,
  SetupGuideLink,
  SetupGuideSection,
  SetupGuideSectionStatus,
  SetupGuideStep,
} from "@/schemas/services";

import {
  ACTIVATE_SECTION,
  CREDENTIAL_GUIDES,
  displayName,
  IMPORT_SECTION,
  INTRO_EXISTING,
  INTRO_EXTRA,
  INTRO_EXTRA_DISCORD_BOT,
  INTRO_EXTRA_GITHUB_NOT_DETECTED,
  INTRO_EXTRA_GOOGLE,
  INTRO_EXTRA_SLACK_WEBHOOK,
  INTRO_NEW,
  NODE_CREDENTIAL_TYPE,
  OWN_API_SECTION,
  PLACEHOLDERS_SECTION,
  SCHEDULE_SECTION,
  TEMPLATE_OPEN,
  TEMPLATE_PUBLISH,
  TEMPLATE_REUSE,
  TEMPLATE_SAVE,
  TEMPLATE_SAVE_OAUTH,
  WEBHOOK_SECTION,
  type CredentialGuide,
  type N8nCredentialType,
  type StepDef,
} from "./content";
import { FALLBACK_ROLE, placeholderHint } from "./hints";
import { SETUP_GUIDES_VERSION } from "./version";

/**
 * `buildSetupGuide` (docs/contract.md section 11 "Phase 3d" G5, D-96): one
 * flow's setup guide, assembled by code from our static content, the stored
 * FlowSpec, its checklist and explanation, and the detected services. Never
 * model text. Pure and deterministic. Every string is capped with the schema
 * caps; the caller still parses the result with `setupGuideSchema`. Throws
 * when a node has no profile or invalid params (the caller logs and returns
 * null). Imported only by src/server/flows/view.ts (and tests).
 */

export interface BuildSetupGuideInput {
  flowId: string;
  spec: FlowSpec;
  checklist: SetupChecklist;
  explanation: FlowExplanation;
  detected: readonly DetectedService[];
}

const TITLE_MAX = 80;
const INTRO_MAX = 600;
const STEP_MAX = 600;
const COPY_MAX = 200;
const MAX_STEPS_PER_SECTION = 60;
const MAX_USED_BY = 40;
const MAX_EVIDENCE = 5;
const PLACEHOLDER_ID = /^YOUR_[A-Z0-9_]{2,40}$/;

/**
 * The two checklist warnings that mean "sends messages or writes data"
 * (contract section 8). A test checks they equal the compiler's constants.
 */
export const WARNING_WRITES_TEXT = "This flow writes data. Try it with test data before using production.";
export const WARNING_MESSAGES_TEXT = "This flow sends messages. Point it at a test channel or address first.";

const STATUS_BY_CLASS: Readonly<Record<CredentialClass, SetupGuideSectionStatus>> = {
  usesExisting: "existing",
  extraSetup: "extra_setup",
  newServices: "new_service",
};

const type = (name: string): string => `${NODE_TYPE_PREFIX}${name}`;

function isCredentialNodeType(nodeType: string): nodeType is keyof typeof NODE_CREDENTIAL_TYPE {
  return Object.hasOwn(NODE_CREDENTIAL_TYPE, nodeType);
}

/** Spec nodes in the explanation's order: trigger first, then the steps (canvas order). */
function orderedNodes(spec: FlowSpec, explanation: FlowExplanation): FlowSpecNode[] {
  const byKey = new Map(spec.nodes.map((node) => [node.key, node]));
  const out: FlowSpecNode[] = [];
  for (const key of [explanation.trigger.nodeKey, ...explanation.steps.map((step) => step.nodeKey)]) {
    const node = byKey.get(key);
    if (node !== undefined && !out.includes(node)) out.push(node);
  }
  for (const node of spec.nodes) if (!out.includes(node)) out.push(node);
  return out;
}

function stepsOf(sectionId: string, texts: readonly { text: string; copy: string | null }[]): SetupGuideStep[] {
  return texts.slice(0, MAX_STEPS_PER_SECTION).map((entry, index) => ({
    id: `${sectionId}:${String(index + 1)}`,
    text: capText(entry.text, STEP_MAX),
    copy: entry.copy === null ? null : capText(entry.copy, COPY_MAX),
  }));
}

function plainSteps(texts: readonly string[]): { text: string; copy: null }[] {
  return texts.map((text) => ({ text, copy: null }));
}

function section(
  base: Omit<SetupGuideSection, "title" | "intro" | "usedBy" | "evidence"> & {
    title: string;
    intro: string;
    usedBy?: readonly string[];
    evidence?: readonly string[];
  },
): SetupGuideSection {
  return {
    ...base,
    title: capText(base.title, TITLE_MAX),
    intro: capText(base.intro, INTRO_MAX),
    usedBy: [...(base.usedBy ?? [])].slice(0, MAX_USED_BY),
    evidence: [...(base.evidence ?? [])].slice(0, MAX_EVIDENCE),
  };
}

function chooseVariant(
  guide: CredentialGuide,
  status: SetupGuideSectionStatus,
  provider: DetectedService["provider"],
): { steps: readonly StepDef[]; providerLinks: readonly SetupGuideLink[] } {
  if (status === "existing") {
    const providerSteps = provider === null ? undefined : guide.variants[provider];
    if (provider !== null && providerSteps !== undefined) {
      return { steps: providerSteps, providerLinks: guide.providerLinks?.[provider] ?? [] };
    }
    return { steps: guide.variants.existing ?? guide.variants.new, providerLinks: [] };
  }
  if (status === "extra_setup") return { steps: guide.variants.extra ?? guide.variants.new, providerLinks: [] };
  return { steps: guide.variants.new, providerLinks: [] };
}

function intro(guide: CredentialGuide, status: SetupGuideSectionStatus, entry: DetectedService | undefined): string {
  const name = displayName(guide.credential, entry?.provider ?? null);
  if (status === "existing") return INTRO_EXISTING(name);
  if (status === "new_service") return INTRO_NEW(name);
  if (guide.credential === "GitHub" && entry === undefined) return INTRO_EXTRA_GITHUB_NOT_DETECTED;
  if (guide.credential === "Google") return INTRO_EXTRA_GOOGLE;
  if (guide.credential === "Slack" && entry !== undefined && !entry.pasteReady) return INTRO_EXTRA_SLACK_WEBHOOK;
  if (guide.credential === "Discord" && entry !== undefined && !entry.pasteReady) return INTRO_EXTRA_DISCORD_BOT;
  return INTRO_EXTRA(name);
}

function expandSteps(steps: readonly StepDef[], guide: CredentialGuide, usedBy: readonly string[]) {
  const out: { text: string; copy: string | null }[] = [];
  for (const step of steps) {
    if (step === "{open}") out.push({ text: TEMPLATE_OPEN(usedBy[0] ?? guide.n8nName, guide.n8nName), copy: null });
    else if (step === "{save}") out.push({ text: TEMPLATE_SAVE, copy: null });
    else if (step === "{save-oauth}") out.push({ text: TEMPLATE_SAVE_OAUTH, copy: null });
    else if (step === "{reuse}") {
      if (usedBy.length >= 2) out.push({ text: TEMPLATE_REUSE(usedBy.slice(1)), copy: null });
    } else out.push({ text: step.text, copy: step.copy ?? null });
  }
  return out;
}

function credentialSections(nodes: readonly FlowSpecNode[], detected: readonly DetectedService[]): SetupGuideSection[] {
  const usedBy = new Map<N8nCredentialType, string[]>();
  for (const node of nodes) {
    if (!isCredentialNodeType(node.nodeType)) continue;
    const credentialType = NODE_CREDENTIAL_TYPE[node.nodeType];
    const labels = usedBy.get(credentialType) ?? [];
    if (!labels.includes(node.label)) labels.push(node.label);
    usedBy.set(credentialType, labels);
  }
  const out: SetupGuideSection[] = [];
  for (const [credentialType, labels] of usedBy) {
    const guide = CREDENTIAL_GUIDES[credentialType];
    const entry = detected.find((service) => service.credential === guide.credential);
    const status = STATUS_BY_CLASS[classifyCredential(guide.credential, detected)];
    const provider = entry?.provider ?? null;
    const variant = chooseVariant(guide, status, provider);
    const id = `credential:${credentialType}`;
    out.push(
      section({
        id,
        kind: "credential",
        title: guide.title,
        service: guide.credential,
        n8nCredentialType: credentialType,
        status,
        provider,
        intro: intro(guide, status, entry),
        usedBy: labels,
        evidence: entry?.evidence ?? [],
        steps: stepsOf(id, expandSteps(variant.steps, guide, labels)),
        links: [...guide.links, ...variant.providerLinks].slice(0, 4),
      }),
    );
  }
  return out;
}

/** First role per token, trigger first, then canvas order (the same rule as `explainFlow`). */
function placeholderRoles(nodes: readonly FlowSpecNode[]): Map<string, string> {
  const roles = new Map<string, string>();
  for (const node of nodes) {
    const profile = nodeProfile(node.nodeType);
    if (profile === undefined) throw new Error("unknown node type");
    for (const entry of profile.explain(node.params).placeholders) {
      if (!roles.has(entry.token)) roles.set(entry.token, entry.role);
    }
  }
  return roles;
}

function placeholdersSection(checklist: SetupChecklist, nodes: readonly FlowSpecNode[]): SetupGuideSection | null {
  const entries = checklist.placeholders.filter((entry) => PLACEHOLDER_ID.test(entry.name));
  if (entries.length === 0) return null;
  const roles = placeholderRoles(nodes);
  const steps: SetupGuideStep[] = entries.slice(0, MAX_STEPS_PER_SECTION).map((entry) => {
    const role = roles.get(entry.name) ?? FALLBACK_ROLE;
    const used = entry.usedBy.length === 0 ? "" : ` Used by ${entry.usedBy.join(", ")}.`;
    return {
      id: `placeholder:${entry.name}`,
      text: capText(`${role}. ${placeholderHint(role)}${used}`, STEP_MAX),
      copy: entry.name,
    };
  });
  return section({
    id: "placeholders",
    kind: "placeholders",
    title: PLACEHOLDERS_SECTION.title,
    service: null,
    n8nCredentialType: null,
    status: null,
    provider: null,
    intro: PLACEHOLDERS_SECTION.intro,
    steps,
    links: [],
  });
}

function fixedSection(
  id: string,
  kind: SetupGuideSection["kind"],
  title: string,
  introText: string,
  texts: readonly string[],
  links: readonly SetupGuideLink[] = [],
): SetupGuideSection {
  return section({
    id,
    kind,
    title,
    service: null,
    n8nCredentialType: null,
    status: null,
    provider: null,
    intro: introText,
    steps: stepsOf(id, plainSteps(texts)),
    links: [...links],
  });
}

export function buildSetupGuide(input: BuildSetupGuideInput): SetupGuide {
  const { spec, checklist, explanation, detected } = input;
  const nodes = orderedNodes(spec, explanation);
  const trigger = nodes.find((node) => nodeProfile(node.nodeType)?.isTrigger === true);
  if (trigger === undefined) throw new Error("no trigger");

  const sections: SetupGuideSection[] = [
    fixedSection("import", "import", IMPORT_SECTION.title, IMPORT_SECTION.intro, IMPORT_SECTION.steps, IMPORT_SECTION.links),
    ...credentialSections(nodes, detected),
  ];

  if (nodes.some((node) => node.nodeType === type("httpRequest"))) {
    const targets = explanation.effects.callsExternal;
    sections.push(
      fixedSection("own_api", "own_api", OWN_API_SECTION.title, OWN_API_SECTION.intro, [
        ...(targets.length > 0 ? [OWN_API_SECTION.check(targets)] : []),
        OWN_API_SECTION.auth,
      ]),
    );
  }

  const placeholders = placeholdersSection(checklist, nodes);
  if (placeholders !== null) sections.push(placeholders);

  let triggerKind: "manual" | "webhook" | "schedule" = "manual";
  if (trigger.nodeType === type("webhook")) {
    triggerKind = "webhook";
    sections.push(
      fixedSection("webhook", "webhook", WEBHOOK_SECTION.title, WEBHOOK_SECTION.intro, WEBHOOK_SECTION.steps(trigger.label)),
    );
  } else if (trigger.nodeType === type("scheduleTrigger")) {
    triggerKind = "schedule";
    const cron = trigger.params.cron;
    if (typeof cron !== "string") throw new Error("schedule without cron");
    sections.push(
      fixedSection("schedule", "schedule", SCHEDULE_SECTION.title, SCHEDULE_SECTION.intro, [
        SCHEDULE_SECTION.step(describeCron(cron)),
      ]),
    );
  }

  const testTarget = checklist.warnings.some((w) => w === WARNING_WRITES_TEXT || w === WARNING_MESSAGES_TEXT)
    ? ACTIVATE_SECTION.testTarget
    : "";
  const activateSteps =
    triggerKind === "manual"
      ? [`${ACTIVATE_SECTION.manual}${testTarget}`]
      : [`${ACTIVATE_SECTION[triggerKind]}${testTarget}`, TEMPLATE_PUBLISH];
  sections.push(fixedSection("activate", "activate", ACTIVATE_SECTION.title, ACTIVATE_SECTION.intro, activateSteps));

  return {
    version: SETUP_GUIDES_VERSION,
    stepCount: sections.reduce((sum, s) => sum + s.steps.length, 0),
    sections,
  };
}
