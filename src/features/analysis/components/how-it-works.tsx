"use client";

import { ChevronDownIcon } from "lucide-react";
import { useId, useState } from "react";

import { cn } from "cn";

import { Button } from "@/components/ui/button";
import {
  HOW_IT_WORKS_LABEL,
  STARTS_WHEN_LABEL,
  STEPS_LABEL,
  WHAT_YOU_NEED_LABEL,
  WHY_IT_HELPS_LABEL,
} from "@/features/automation/copy";
import type { HowItWorks } from "@/schemas/recommendation";

function Label({ children }: { children: string }) {
  return <p className="text-xs font-medium text-muted-foreground">{children}</p>;
}

/**
 * "How it works" disclosure on a recommendation card (design.md, Phase 3c):
 * collapsed by default; trigger, numbered steps, optional requirements, benefit.
 * Every string is React text, never HTML.
 */
export function HowItWorksDisclosure({ howItWorks }: { howItWorks: HowItWorks }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();

  return (
    <div className="flex flex-col gap-2">
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-expanded={open}
        aria-controls={panelId}
        onClick={() => setOpen((value) => !value)}
        className="self-start px-0 text-muted-foreground hover:bg-transparent hover:text-foreground"
      >
        {HOW_IT_WORKS_LABEL}
        <ChevronDownIcon aria-hidden="true" className={cn("transition-transform", open && "rotate-180")} />
      </Button>
      {open ? (
        <div id={panelId} className="flex flex-col gap-3 text-sm">
          <div className="flex flex-col gap-1">
            <Label>{STARTS_WHEN_LABEL}</Label>
            <p>{howItWorks.trigger}</p>
          </div>
          <div className="flex flex-col gap-1">
            <Label>{STEPS_LABEL}</Label>
            <ol className="flex list-decimal flex-col gap-1 pl-5">
              {howItWorks.steps.map((step, index) => (
                <li key={index}>{step}</li>
              ))}
            </ol>
          </div>
          {howItWorks.requirements.length > 0 ? (
            <div className="flex flex-col gap-1">
              <Label>{WHAT_YOU_NEED_LABEL}</Label>
              <ul className="flex list-disc flex-col gap-1 pl-5">
                {howItWorks.requirements.map((requirement, index) => (
                  <li key={index}>{requirement}</li>
                ))}
              </ul>
            </div>
          ) : null}
          <div className="flex flex-col gap-1">
            <Label>{WHY_IT_HELPS_LABEL}</Label>
            <p>{howItWorks.benefit}</p>
          </div>
        </div>
      ) : null}
    </div>
  );
}
