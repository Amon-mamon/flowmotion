"use client";

import {
  CheckIcon,
  ChevronDownIcon,
  CircleDotIcon,
  ClockIcon,
  CopyIcon,
  DatabaseIcon,
  DatabaseZapIcon,
  DownloadIcon,
  ExternalLinkIcon,
  GlobeIcon,
  HashIcon,
  MailIcon,
  MessagesSquareIcon,
  NotebookTextIcon,
  PowerIcon,
  SendIcon,
  SheetIcon,
  Table2Icon,
  TextCursorInputIcon,
  WebhookIcon,
  type LucideIcon,
} from "lucide-react";
import { createElement, useEffect, useRef, useState } from "react";

import { Button } from "@/components/ui/button";
import { ReadinessBadge } from "@/features/automation/components/readiness-badge";
import { SERVICE_ICON, readinessLine } from "@/features/automation/services";
import {
  FLOW_COPY,
  setupAllDoneText,
  setupCopyAriaLabel,
  setupProgressText,
  setupSectionDoneText,
  setupUsedByText,
} from "@/features/flows/copy";
import type { SetupProgress } from "@/features/flows/setup-progress";
import type {
  ServiceReadiness,
  SetupGuide,
  SetupGuideSection,
  SetupGuideSectionKind,
  SetupGuideSectionStatus,
} from "@/schemas/services";
import { cn } from "@/lib/utils";

/**
 * Setup guide (docs/design.md "Setup guide (Phase 3d)", D-96, D-97). Flow
 * Motion wrote every string; the client only renders them as plain text. Two
 * modes share one progress store: `full` on the flow's Setup guide tab and
 * `compact` inside the "Review before export" dialog. Progress is browser-only.
 */

const SECTION_ICON: Readonly<Record<Exclude<SetupGuideSectionKind, "credential">, LucideIcon>> = {
  import: DownloadIcon,
  own_api: GlobeIcon,
  placeholders: TextCursorInputIcon,
  webhook: WebhookIcon,
  schedule: ClockIcon,
  activate: PowerIcon,
};

/** Icons by n8n credential type, from `node-catalog.md` "Setup guides" (R3d-2). */
const CREDENTIAL_ICON: Readonly<Record<string, LucideIcon>> = {
  smtp: MailIcon,
  gmailOAuth2: MailIcon,
  googleSheetsOAuth2Api: SheetIcon,
  slackApi: HashIcon,
  discordWebhookApi: MessagesSquareIcon,
  telegramApi: SendIcon,
  notionApi: NotebookTextIcon,
  airtableTokenApi: Table2Icon,
  githubApi: CircleDotIcon,
  postgres: DatabaseIcon,
  supabaseApi: DatabaseZapIcon,
};

function sectionIcon(section: SetupGuideSection): LucideIcon {
  if (section.kind === "credential") {
    const byType = section.n8nCredentialType === null ? undefined : CREDENTIAL_ICON[section.n8nCredentialType];
    if (byType !== undefined) return byType;
    if (section.service !== null) return SERVICE_ICON[section.service];
  }
  return SECTION_ICON[section.kind === "credential" ? "import" : section.kind];
}

const STATUS_LABEL: Readonly<Record<SetupGuideSectionStatus, string>> = {
  existing: FLOW_COPY.setupStatusExisting,
  extra_setup: FLOW_COPY.setupStatusExtraSetup,
  new_service: FLOW_COPY.setupStatusNewService,
};

function StatusChip({ status }: { status: SetupGuideSectionStatus }) {
  const existing = status === "existing";
  return (
    <span
      data-status={status}
      className={cn(
        "inline-flex shrink-0 items-center rounded-md border px-2 py-0.5 text-xs font-medium",
        existing ? "border-border text-foreground" : "border-primary text-primary",
      )}
    >
      {STATUS_LABEL[status]}
    </span>
  );
}

function ProgressBar({ done, total }: { done: number; total: number }) {
  const percent = total === 0 ? 0 : Math.min(100, Math.round((done / total) * 100));
  return (
    <div
      role="progressbar"
      aria-label="Setup progress"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={done}
      className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2"
    >
      <div
        aria-hidden="true"
        className="h-full rounded-full bg-primary transition-[width] duration-200 motion-reduce:transition-none"
        style={{ width: `${percent}%` }}
      />
    </div>
  );
}

function ProgressSummary({
  done,
  total,
  onReset,
}: {
  done: number;
  total: number;
  onReset?: () => void;
}) {
  const allDone = total > 0 && done === total;
  return (
    <div className="flex flex-col gap-2">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <p className="flex items-center gap-2 text-sm font-medium tabular-nums">
          {allDone ? (
            <>
              <CheckIcon aria-hidden="true" className="size-4 text-primary" />
              {setupAllDoneText(total)}
            </>
          ) : (
            setupProgressText(done, total)
          )}
        </p>
        {onReset !== undefined && done > 0 ? (
          <button
            type="button"
            onClick={onReset}
            className="text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {FLOW_COPY.setupReset}
          </button>
        ) : null}
      </div>
      <ProgressBar done={done} total={total} />
    </div>
  );
}

/** Mono value plus a Copy button with the "Copied" / "Copy failed" states. */
function CopyValue({ value }: { value: string }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(
    () => () => {
      if (timer.current !== null) clearTimeout(timer.current);
    },
    [],
  );

  const copy = async () => {
    let next: "copied" | "failed" = "failed";
    try {
      await navigator.clipboard.writeText(value);
      next = "copied";
    } catch {
      next = "failed";
    }
    setState(next);
    if (timer.current !== null) clearTimeout(timer.current);
    timer.current = setTimeout(() => setState("idle"), 2000);
  };

  const Icon = state === "copied" ? CheckIcon : CopyIcon;
  const label = state === "copied" ? FLOW_COPY.copied : state === "failed" ? FLOW_COPY.copyFailed : FLOW_COPY.copy;

  return (
    <div className="mt-1 flex flex-wrap items-center gap-2">
      <span className="rounded-md bg-surface-2 px-2 py-0.5 font-mono text-xs break-all select-all">{value}</span>
      <Button
        type="button"
        size="sm"
        variant="outline"
        aria-label={setupCopyAriaLabel(value)}
        onClick={() => void copy()}
      >
        <Icon aria-hidden="true" />
        {label}
      </Button>
    </div>
  );
}

function StepList({ section, progress }: { section: SetupGuideSection; progress: SetupProgress }) {
  return (
    <ol className="flex list-decimal flex-col gap-3 pl-5">
      {section.steps.map((step) => {
        const done = progress.isDone(step.id);
        return (
          <li key={step.id} data-step-id={step.id} data-done={done ? "true" : undefined} className="text-sm">
            <label className="flex items-start gap-2">
              <input
                type="checkbox"
                checked={done}
                onChange={() => progress.toggle(step.id)}
                className="mt-0.5 size-5 shrink-0 rounded border border-border-hover accent-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary"
              />
              <span className={cn("break-words", done ? "text-muted-foreground" : "text-foreground")}>
                {step.text}
              </span>
            </label>
            {step.copy !== null ? <CopyValue value={step.copy} /> : null}
          </li>
        );
      })}
    </ol>
  );
}

function ReadinessSummary({ readiness }: { readiness: ServiceReadiness | null }) {
  if (readiness === null) return null;
  return (
    <div className="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
      <ReadinessBadge level={readiness.level} />
      <p className="text-sm text-muted-foreground break-words">{readinessLine(readiness)}</p>
    </div>
  );
}

function SectionCard({
  section,
  index,
  progress,
  mode,
  expanded,
  onToggle,
}: {
  section: SetupGuideSection;
  index: number;
  progress: SetupProgress;
  mode: "full" | "compact";
  expanded: boolean;
  onToggle: () => void;
}) {
  const done = section.steps.filter((step) => progress.isDone(step.id)).length;
  const complete = done === section.steps.length;
  const panelId = `setup-section-${index}-steps`;
  const usedBy = setupUsedByText(section.usedBy);
  // Compact mode sits under the dialog's own H3, so its section titles are H4 (R3d-7).
  const Heading = mode === "full" ? "h3" : "h4";

  return (
    <li className="relative rounded-xl border border-border bg-card">
      {index > 0 ? (
        <span aria-hidden="true" className="absolute -top-4 left-8 hidden h-4 w-px bg-border md:block" />
      ) : null}
      <div className="flex flex-col gap-3 p-4">
        <div className="flex flex-wrap items-center gap-2.5">
          <span
            aria-hidden="true"
            data-complete={complete ? "true" : undefined}
            className={cn(
              "flex shrink-0 items-center justify-center rounded-lg border bg-background text-primary",
              mode === "full" ? "size-9" : "size-7",
              complete ? "border-primary" : "border-border",
            )}
          >
            {complete ? (
              <CheckIcon className="size-4" />
            ) : (
              createElement(sectionIcon(section), { className: "size-4" })
            )}
          </span>
          <Heading className="text-base font-medium break-words">{section.title}</Heading>
          {section.status !== null ? <StatusChip status={section.status} /> : null}
          <div className="ml-auto flex items-center gap-2">
            <span className="text-xs text-muted-foreground tabular-nums">
              {setupSectionDoneText(done, section.steps.length)}
            </span>
            <button
              type="button"
              aria-expanded={expanded}
              aria-controls={panelId}
              onClick={onToggle}
              className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"
            >
              {expanded ? FLOW_COPY.setupHideSteps : FLOW_COPY.setupShowSteps}
              <ChevronDownIcon
                aria-hidden="true"
                className={cn("size-3 transition-transform", expanded && "rotate-180")}
              />
            </button>
          </div>
        </div>

        <div id={panelId} hidden={!expanded} className="flex flex-col gap-3">
          {mode === "full" ? (
            <>
              {usedBy !== null ? <p className="text-xs text-muted-foreground break-words">{usedBy}</p> : null}
              {section.evidence.length > 0 ? (
                <div className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{FLOW_COPY.setupFoundInCode}</span>
                  {section.evidence.map((name) => (
                    <span
                      key={name}
                      className="rounded-md border border-border bg-background px-1.5 py-0.5 font-mono break-all"
                    >
                      {name}
                    </span>
                  ))}
                </div>
              ) : null}
              <p className="text-sm break-words">{section.intro}</p>
            </>
          ) : null}

          <StepList section={section} progress={progress} />

          {mode === "full" && section.links.length > 0 ? (
            <div className="flex flex-col gap-1">
              <p className="text-xs font-medium text-muted-foreground">{FLOW_COPY.setupOfficialGuides}</p>
              <ul className="flex flex-col gap-1 text-sm">
                {section.links.map((link) => (
                  <li key={link.url}>
                    <a
                      href={link.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex items-center gap-1 text-primary underline-offset-4 hover:underline"
                    >
                      {link.label}
                      <ExternalLinkIcon aria-hidden="true" className="size-3" />
                      <span className="sr-only">{FLOW_COPY.opensInNewTab}</span>
                    </a>
                  </li>
                ))}
              </ul>
            </div>
          ) : null}
        </div>
      </div>
    </li>
  );
}

export function SetupGuide({
  guide,
  progress,
  readiness,
  mode = "full",
  headingId,
  onOpenFullGuide,
}: {
  guide: SetupGuide;
  progress: SetupProgress;
  readiness: ServiceReadiness | null;
  mode?: "full" | "compact";
  headingId?: string;
  /** Compact mode only: "Open the full setup guide". */
  onOpenFullGuide?: () => void;
}) {
  // Complete sections start collapsed; every other section starts expanded.
  // The guide mounts after the flow data arrives, so the saved progress is
  // already known on this first render.
  const [completeOnMount] = useState(() => new Set(progress.doneIds));
  const [expanded, setExpanded] = useState<Record<string, boolean>>(() => {
    const initial: Record<string, boolean> = {};
    for (const section of guide.sections) {
      initial[section.id] =
        mode === "compact" ? false : !section.steps.every((step) => completeOnMount.has(step.id));
    }
    return initial;
  });

  const toggleSection = (id: string) =>
    setExpanded((current) => ({ ...current, [id]: !current[id] }));

  return (
    <div className="flex flex-col gap-4" data-setup-guide={mode}>
      {mode === "full" ? (
        <section className="rounded-xl border border-border bg-card p-6">
          <div className="flex flex-col gap-3">
            <h2 id={headingId ?? "setup-guide-heading"} className="text-lg font-semibold">
              {FLOW_COPY.setupHeading}
            </h2>
            <p className="text-sm text-muted-foreground break-words">{FLOW_COPY.setupBody}</p>
            <ReadinessSummary readiness={readiness} />
            <ProgressSummary done={progress.doneCount} total={progress.total} onReset={progress.reset} />
            <p className="text-xs text-muted-foreground">{FLOW_COPY.setupSavedLocally}</p>
          </div>
        </section>
      ) : (
        <div className="flex flex-col gap-3">
          <ReadinessSummary readiness={readiness} />
          <ProgressSummary done={progress.doneCount} total={progress.total} />
        </div>
      )}

      <ol className="flex flex-col gap-4">
        {guide.sections.map((section, index) => (
          <SectionCard
            key={section.id}
            section={section}
            index={index}
            progress={progress}
            mode={mode}
            expanded={expanded[section.id] === true}
            onToggle={() => toggleSection(section.id)}
          />
        ))}
      </ol>

      {mode === "compact" ? (
        <button
          type="button"
          onClick={onOpenFullGuide}
          className="w-fit text-sm text-primary underline-offset-4 hover:underline"
        >
          {FLOW_COPY.setupOpenFull}
        </button>
      ) : null}
    </div>
  );
}
