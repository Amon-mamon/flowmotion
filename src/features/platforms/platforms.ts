import { DEFAULT_PLATFORM_STYLE, type PlatformStyle } from "@/features/flows/canvas-style";
import {
  PLATFORM_IDS,
  PLATFORM_LABELS,
  isLivePlatform,
  type LivePlatformId,
  type PlatformId,
} from "@/schemas/platform";

/** Picker card per platform (design.md "Platforms (Phase 5a)"; exact copy, OQ-48). */
export type PlatformCard = {
  id: PlatformId;
  label: string;
  description: string;
  live: boolean;
};

const DESCRIPTIONS: Readonly<Record<PlatformId, string>> = {
  n8n: "Open-source workflow automation. You download a JSON file and import it into n8n.",
  make: "Visual automation scenarios. You will import a blueprint file into Make.",
  activepieces: "Open-source automation. You will import a JSON file into Activepieces.",
  zapier: "Zaps you build step by step in Zapier with Flow Motion's guide. No file to import.",
};

/** One card per `PLATFORM_IDS` id, in that order. */
export const PLATFORM_CARDS: readonly PlatformCard[] = PLATFORM_IDS.map((id) => ({
  id,
  label: PLATFORM_LABELS[id],
  description: DESCRIPTIONS[id],
  live: isLivePlatform(id),
}));

/** The export file name rule: `<slug><extension>`, else `fallback` (R5a-8). */
export type PlatformExportFile = {
  /** Lowercase letters, digits and dots only, starting with a dot. */
  extension: string;
  fallback: string;
};

export type PlatformCopy = {
  exportHeading: string;
  exportButton: string;
  importHelper: string;
  canvasStyle: PlatformStyle;
  exportFile: PlatformExportFile;
};

/** Flow page copy per live platform (design.md; n8n values are today's exact strings). */
export const PLATFORM_COPY: Readonly<Record<LivePlatformId, PlatformCopy>> = {
  n8n: {
    exportHeading: "Export to n8n",
    exportButton: "Download n8n JSON",
    importHelper: "In n8n, choose Import from File and select this file. Flow Motion does not run flows for you.",
    canvasStyle: "n8n",
    exportFile: { extension: ".n8n.json", fallback: "flow.n8n.json" },
  },
};

/** Canvas style for a flow's platform; a platform that is not live uses the default (R5a-8). */
export const canvasStyleFor = (platform: PlatformId): PlatformStyle =>
  isLivePlatform(platform) ? PLATFORM_COPY[platform].canvasStyle : DEFAULT_PLATFORM_STYLE;

/**
 * State of one card in the Generate pop-up (design.md "Platforms (Phase 5a)",
 * D-131, D-133). Precedence: coming soon, then already generated, then not
 * available; otherwise available.
 */
export type PlatformChoiceState =
  | { kind: "available" }
  | { kind: "coming_soon" }
  | { kind: "already_generated" }
  | { kind: "unsupported"; reason: string };

export type PlatformChoice = { card: PlatformCard; state: PlatformChoiceState };

/** Minimal shapes so this stays pure and easy to test. */
type SupportEntry = { platform: PlatformId; supported: boolean; reason: string | null };
type FlowEntry = { platform: PlatformId; status: "generating" | "ready" | "failed" };

/** Reason used only if the server list lacks an entry (the schema forbids it). */
const MISSING_SUPPORT_REASON = "Not available";

const isActiveFlow = (flow: FlowEntry) => flow.status === "generating" || flow.status === "ready";

/**
 * One choice per `PLATFORM_CARDS` entry, in that order. The support state
 * always comes from the server's `platformSupport`; it is never computed here.
 */
export function platformChoices(
  platformSupport: readonly SupportEntry[],
  flows: readonly FlowEntry[],
): PlatformChoice[] {
  return PLATFORM_CARDS.map((card) => {
    if (!card.live) return { card, state: { kind: "coming_soon" } };
    if (flows.some((flow) => flow.platform === card.id && isActiveFlow(flow))) {
      return { card, state: { kind: "already_generated" } };
    }
    const support = platformSupport.find((entry) => entry.platform === card.id);
    if (support === undefined || !support.supported) {
      return { card, state: { kind: "unsupported", reason: support?.reason ?? MISSING_SUPPORT_REASON } };
    }
    return { card, state: { kind: "available" } };
  });
}

/**
 * "Generate flow" visibility on a recommendation card (design.md "Card action
 * area", D-133): shown when a supported live platform has no active flow, or
 * when no flow is active at all (so the pop-up can show why nothing fits).
 */
export function showGenerateButton(
  platformSupport: readonly SupportEntry[],
  flows: readonly FlowEntry[],
): boolean {
  if (!flows.some(isActiveFlow)) return true;
  return platformChoices(platformSupport, flows).some((choice) => choice.state.kind === "available");
}

/** Platforms on the "Builds in" line: supported entries in `PLATFORM_IDS` order, live only. */
export function buildsInPlatforms(platformSupport: readonly SupportEntry[]): LivePlatformId[] {
  return PLATFORM_IDS.filter(
    (id): id is LivePlatformId =>
      isLivePlatform(id) && platformSupport.some((entry) => entry.platform === id && entry.supported),
  );
}

function joinLabels(labels: readonly string[]): string {
  if (labels.length <= 1) return labels.join("");
  if (labels.length === 2) return `${labels[0]} and ${labels[1]}`;
  return `${labels.slice(0, -1).join(", ")}, and ${labels[labels.length - 1]}`;
}

/** Muted note under the recommendations count line (design.md, exact copy). */
export function comingSoonNote(): string {
  const base = "Each recommendation shows the platforms that can build it. You choose one when you generate.";
  const soon = PLATFORM_CARDS.filter((card) => !card.live).map((card) => card.label);
  if (soon.length === 0) return base;
  return `${base} ${joinLabels(soon)} ${soon.length === 1 ? "is" : "are"} coming soon.`;
}

/** Pop-up and card copy (design.md "Platforms (Phase 5a)" and "Card action area"; exact). */
export const PLATFORM_UI_COPY = {
  dialogTitle: "Choose a platform",
  dialogDescription: "Choose where this automation will be built. Platforms that can't build it show why.",
  comingSoon: "Coming soon",
  notAvailable: "Not available",
  alreadyGenerated: "Already generated",
  allGenerated: "Every available platform already has a flow for this automation.",
  noneAvailable: "No available platform can build this automation yet.",
  buildsIn: "Builds in",
  buildsInNone: "No available platform can build this yet.",
  generateFor: (label: string) => `Generate for ${label}`,
  rowReady: "Flow ready",
  rowGenerating: "Generating",
  rowFailed: "Last attempt failed",
  rowView: "View",
  rowViewProgress: "View progress",
  rowViewDetails: "View details",
  rowViewName: (label: string) => `View ${label} flow`,
  rowViewProgressName: (label: string) => `View ${label} flow progress`,
  rowViewDetailsName: (label: string) => `View ${label} flow details`,
} as const;
