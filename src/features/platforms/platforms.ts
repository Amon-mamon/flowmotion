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

export type PlatformCopy = {
  exportHeading: string;
  exportButton: string;
  importHelper: string;
  canvasStyle: "n8n";
};

/** Flow page copy per live platform (design.md; n8n values are today's exact strings). */
export const PLATFORM_COPY: Readonly<Record<LivePlatformId, PlatformCopy>> = {
  n8n: {
    exportHeading: "Export to n8n",
    exportButton: "Download n8n JSON",
    importHelper: "In n8n, choose Import from File and select this file. Flow Motion does not run flows for you.",
    canvasStyle: "n8n",
  },
};
