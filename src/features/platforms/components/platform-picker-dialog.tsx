"use client";

import { CheckIcon, InfoIcon, WorkflowIcon } from "lucide-react";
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
import type { Recommendation } from "@/features/analysis/schemas";
import { GenerateErrorNotice } from "@/features/flows/components/generate-error-notice";
import { FLOW_COPY } from "@/features/flows/copy";
import { PLATFORM_UI_COPY, platformChoices, type PlatformChoice } from "@/features/platforms/platforms";
import { readLastPlatform } from "@/features/platforms/platform-storage";
import { cn } from "@/lib/utils";
import { PLATFORM_LABELS, isLivePlatform, type LivePlatformId, type PlatformId } from "@/schemas/platform";

type Props = {
  projectId: string;
  /** Used for element ids only. */
  recommendationId: string;
  platformSupport: Recommendation["platformSupport"];
  flows: Recommendation["flows"];
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Sends the generate request for the chosen platform (the pop-up never posts by itself). */
  onGenerate: (platform: LivePlatformId) => void;
  pending: boolean;
  /** The last generate error while the pop-up is open, or null. */
  error: unknown;
};

const selectableIds = (choices: readonly PlatformChoice[]): LivePlatformId[] =>
  choices.flatMap((choice) =>
    choice.state.kind === "available" && isLivePlatform(choice.card.id) ? [choice.card.id] : [],
  );

/** Last used platform when selectable, else the first selectable one, else none (design.md). */
function preselect(projectId: string, selectable: readonly LivePlatformId[]): LivePlatformId | null {
  const stored = readLastPlatform(projectId);
  if (selectable.includes(stored)) return stored;
  return selectable[0] ?? null;
}

const BADGE_CLASS = "shrink-0 rounded-md border border-border px-1.5 py-0.5 text-xs text-muted-foreground";

/**
 * Generate platform pop-up (design.md "Platforms (Phase 5a)", D-126, D-133):
 * opened by "Generate flow" on a recommendation card. Card states come from
 * the server's `platformSupport` and the card's `flows`.
 */
export function PlatformPickerDialog({
  projectId,
  recommendationId,
  platformSupport,
  flows,
  open,
  onOpenChange,
  onGenerate,
  pending,
  error,
}: Props) {
  const choices = platformChoices(platformSupport, flows);
  const selectable = selectableIds(choices);

  const [selected, setSelected] = useState<LivePlatformId | null>(() =>
    open ? preselect(projectId, selectable) : null,
  );
  // Read the stored choice each time the pop-up opens (adjust state on prop change).
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) setSelected(preselect(projectId, selectable));
  }
  // A platform that stops being selectable while open (another tab generated it) is
  // unselected; the others stay selectable and nothing is chosen for the user (R5a-7).
  const current = selected !== null && selectable.includes(selected) ? selected : null;

  const cardRefs = useRef(new Map<PlatformId, HTMLDivElement>());

  function handleOpenChange(next: boolean) {
    if (!next && pending) return;
    onOpenChange(next);
  }

  function choose(id: LivePlatformId) {
    setSelected(id);
    cardRefs.current.get(id)?.focus();
  }

  function onCardKeyDown(event: KeyboardEvent<HTMLDivElement>, choice: PlatformChoice) {
    const key = event.key;
    if (key === "Enter" || key === " ") {
      event.preventDefault();
      if (choice.state.kind === "available" && isLivePlatform(choice.card.id)) choose(choice.card.id);
      return;
    }
    const step = key === "ArrowDown" || key === "ArrowRight" ? 1 : key === "ArrowUp" || key === "ArrowLeft" ? -1 : 0;
    if (step === 0) return;
    event.preventDefault();
    if (selectable.length === 0) return;
    const index = current === null ? -1 : selectable.indexOf(current);
    const nextIndex = index === -1 ? (step === 1 ? 0 : selectable.length - 1) : (index + step + selectable.length) % selectable.length;
    choose(selectable[nextIndex]!);
  }

  const anyAlreadyGenerated = choices.some((choice) => choice.state.kind === "already_generated");
  // With nothing selected, keep one card reachable by Tab so its reason can be read.
  const tabTarget: PlatformId | undefined = current ?? choices[0]?.card.id;

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent className="sm:max-w-[480px]" showCloseButton={false}>
        <DialogHeader>
          <DialogTitle>{PLATFORM_UI_COPY.dialogTitle}</DialogTitle>
          <DialogDescription>{PLATFORM_UI_COPY.dialogDescription}</DialogDescription>
        </DialogHeader>

        <div role="radiogroup" aria-label="Automation platform" className="flex flex-col gap-2">
          {choices.map((choice) => {
            const { card, state } = choice;
            const enabled = state.kind === "available";
            const checked = enabled && card.id === current;
            const reasonId = `platform-reason-${recommendationId}-${card.id}`;
            return (
              <div
                key={card.id}
                ref={(node) => {
                  if (node) cardRefs.current.set(card.id, node);
                  else cardRefs.current.delete(card.id);
                }}
                role="radio"
                aria-checked={checked}
                aria-disabled={enabled ? undefined : true}
                aria-describedby={state.kind === "unsupported" ? reasonId : undefined}
                tabIndex={card.id === tabTarget ? 0 : -1}
                data-platform={card.id}
                data-state={state.kind}
                onClick={() => {
                  if (enabled && isLivePlatform(card.id)) choose(card.id);
                }}
                onKeyDown={(event) => onCardKeyDown(event, choice)}
                className={cn(
                  "flex items-start justify-between gap-3 rounded-xl border bg-surface p-4 outline-none focus-visible:ring-3 focus-visible:ring-ring/50",
                  checked ? "border-2 border-primary p-[15px]" : "border-border",
                  enabled ? "cursor-pointer hover:bg-surface-2" : "cursor-not-allowed",
                )}
              >
                <span className="flex min-w-0 flex-col gap-1">
                  <span className={cn("font-medium", enabled ? "text-foreground" : "text-muted-foreground")}>
                    {card.label}
                  </span>
                  <span className="text-sm text-muted-foreground">{card.description}</span>
                  {state.kind === "unsupported" ? (
                    <span id={reasonId} className="flex items-center gap-1.5 text-xs text-muted-foreground">
                      <InfoIcon aria-hidden="true" className="size-3.5 shrink-0" />
                      {state.reason}
                    </span>
                  ) : null}
                </span>
                {state.kind === "available" ? (
                  checked ? (
                    <CheckIcon aria-hidden="true" className="size-4 shrink-0 text-primary" />
                  ) : null
                ) : (
                  <span className={BADGE_CLASS}>
                    {state.kind === "coming_soon"
                      ? PLATFORM_UI_COPY.comingSoon
                      : state.kind === "already_generated"
                        ? PLATFORM_UI_COPY.alreadyGenerated
                        : PLATFORM_UI_COPY.notAvailable}
                  </span>
                )}
              </div>
            );
          })}
        </div>

        {/* Only when no platform can be chosen at all, not when nothing is chosen yet (R5a-7). */}
        {selectable.length === 0 ? (
          <p className="text-sm text-muted-foreground" data-testid="platform-none-selectable">
            {anyAlreadyGenerated ? PLATFORM_UI_COPY.allGenerated : PLATFORM_UI_COPY.noneAvailable}
          </p>
        ) : null}

        {error ? <GenerateErrorNotice error={error} /> : null}

        <DialogFooter>
          <Button type="button" variant="outline" onClick={() => handleOpenChange(false)} disabled={pending}>
            Cancel
          </Button>
          <Button
            type="button"
            onClick={() => {
              if (current !== null) onGenerate(current);
            }}
            disabled={pending || current === null}
          >
            <WorkflowIcon aria-hidden="true" />
            {pending
              ? FLOW_COPY.generatePending
              : current === null
                ? FLOW_COPY.generate
                : PLATFORM_UI_COPY.generateFor(PLATFORM_LABELS[current])}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
