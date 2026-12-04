"use client";

import { CheckIcon, SparklesIcon } from "lucide-react";
import { useRef, useState, type KeyboardEvent } from "react";

import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { AnalyzeErrorNotice } from "@/features/analysis/components/analyze-error-notice";
import { useStartAnalysis } from "@/features/analysis/use-start-analysis";
import { PLATFORM_CARDS, type PlatformCard } from "@/features/platforms/platforms";
import { readLastPlatform } from "@/features/platforms/platform-storage";
import { cn } from "@/lib/utils";
import { PLATFORM_LABELS, isLivePlatform, type LivePlatformId, type PlatformId } from "@/schemas/platform";

type Props = {
  projectId: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Retry on an analysis page: that analysis's platform, used when it is live. */
  initialPlatform?: PlatformId;
};

const LIVE_CARDS = PLATFORM_CARDS.filter(
  (card): card is PlatformCard & { id: LivePlatformId } => card.live && isLivePlatform(card.id),
);

function preselect(projectId: string, initial: PlatformId | undefined): LivePlatformId {
  if (initial !== undefined && isLivePlatform(initial)) return initial;
  return readLastPlatform(projectId);
}

/**
 * Platform chooser opened by Analyze, Re-analyze, and Retry (design.md
 * "Platforms (Phase 5a)"). Never posts by itself; "Analyze for <label>" does.
 */
export function PlatformPickerDialog({ projectId, open, onOpenChange, initialPlatform }: Props) {
  const start = useStartAnalysis(projectId, { onStarted: () => onOpenChange(false) });
  const [selected, setSelected] = useState<LivePlatformId>(() =>
    open ? preselect(projectId, initialPlatform) : "n8n",
  );
  // Read the stored choice each time the dialog opens (adjust state on prop change).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSelected(preselect(projectId, initialPlatform));
  }

  const cardRefs = useRef(new Map<PlatformId, HTMLDivElement>());

  function handleOpenChange(next: boolean) {
    if (!next && start.isPending) return;
    if (!next) start.reset();
    onOpenChange(next);
  }

  function choose(id: LivePlatformId) {
    setSelected(id);
    cardRefs.current.get(id)?.focus();
  }

  function onCardKeyDown(event: KeyboardEvent<HTMLDivElement>, card: PlatformCard) {
    const key = event.key;
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (card.live && isLivePlatform(card.id)) choose(card.id);
      return;
    }
    const step = key === "ArrowDown" || key === "ArrowRight" ? 1 : key === "ArrowUp" || key === "ArrowLeft" ? -1 : 0;
    if (step === 0 || LIVE_CARDS.length === 0) return;
    event.preventDefault();
    const index = LIVE_CARDS.findIndex((c) => c.id === selected);
    const nextIndex = (Math.max(index, 0) + step + LIVE_CARDS.length) % LIVE_CARDS.length;
    choose(LIVE_CARDS[nextIndex]!.id);
  }

  const label = PLATFORM_LABELS[selected];

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[480px]" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>Choose a platform</DialogTitle>
          <DialogDescription>
            Flow Motion suggests only automations that can be built on the platform you choose. You choose each
            time you analyze.
          </DialogDescription>
        </DialogHeader>

        <div role="radiogroup" aria-label="Automation platform" className="flex flex-col gap-2">
          {PLATFORM_CARDS.map((card) => {
            const checked = card.live && card.id === selected;
            return (
              <div
                key={card.id}
                ref={(node) => {
                  if (node) cardRefs.current.set(card.id, node);
                  else cardRefs.current.delete(card.id);
                }}
                role="radio"
                aria-checked={checked}
                aria-disabled={card.live ? undefined : true}
                tabIndex={checked ? 0 : -1}
                data-platform={card.id}
                onClick={() => {
                  if (card.live && isLivePlatform(card.id)) choose(card.id);
                }}
                onKeyDown={(event) => onCardKeyDown(event, card)}
                className={cn(
                  "flex items-start justify-between gap-3 rounded-xl border bg-surface p-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  checked ? "border-2 border-primary p-[15px]" : "border-border",
                  card.live ? "cursor-pointer hover:bg-surface-2" : "cursor-not-allowed",
                )}
              >
                <span className="flex min-w-0 flex-col gap-1">
                  <span className={cn("font-medium", card.live ? "text-foreground" : "text-muted-foreground")}>
                    {card.label}
                  </span>
                  <span className="text-sm text-muted-foreground">{card.description}</span>
                </span>
                {card.live ? (
                  checked ? (
                    <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-primary" />
                  ) : null
                ) : (
                  <span className="shrink-0 rounded-md border border-border px-1.5 py-0.5 text-xs text-muted-foreground">
                    Coming soon
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {start.error ? <AnalyzeErrorNotice error={start.error} /> : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={start.isPending}>
            Cancel
          </Button>
          <Button type="button" onClick={() => start.start(selected)} disabled={start.isPending}>
            <SparklesIcon aria-hidden="true" />
            {start.isPending ? "Starting…" : `Analyze for ${label}`}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
