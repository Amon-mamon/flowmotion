"use client";

import {
  ClockIcon,
  DatabaseIcon,
  GitBranchIcon,
  KeyRoundIcon,
  ListOrderedIcon,
  MessageSquareIcon,
  PackageIcon,
  RadarIcon,
  RouteIcon,
  WebhookIcon,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { COPY, SIGNAL_HEADING, SIGNAL_HINT, fileLocation } from "@/features/analysis/copy";
import { SIGNAL_KINDS, type Signal } from "@/features/analysis/schemas";

/** Rows longer than this start collapsed (owner feedback 2026-12-01). */
export const SIGNAL_GROUP_PREVIEW = 8;

const SIGNAL_ICON: Readonly<Record<Signal["kind"], LucideIcon>> = {
  route: RouteIcon,
  webhook: WebhookIcon,
  schedule: ClockIcon,
  queue_consumer: ListOrderedIcon,
  messaging: MessageSquareIcon,
  db_write: DatabaseIcon,
  ci_workflow: GitBranchIcon,
  env_var: KeyRoundIcon,
  dependency: PackageIcon,
};

function SignalRow({ kind, group }: { kind: Signal["kind"]; group: Signal[] }) {
  const [expanded, setExpanded] = useState(false);
  const headingId = `signals-${kind}`;
  const listId = `signals-${kind}-list`;
  const collapsible = group.length > SIGNAL_GROUP_PREVIEW;
  const shown = collapsible && !expanded ? group.slice(0, SIGNAL_GROUP_PREVIEW) : group;
  const Icon = SIGNAL_ICON[kind];

  return (
    <section
      aria-labelledby={headingId}
      data-signal-group={kind}
      className="grid gap-4 p-4 md:grid-cols-[minmax(0,15rem)_minmax(0,1fr)] md:gap-6 md:p-5"
    >
      <div className="flex items-start gap-3">
        <span
          aria-hidden="true"
          className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-border bg-background text-primary"
        >
          <Icon className="size-4" />
        </span>
        <div className="flex min-w-0 flex-col gap-1">
          <h3 id={headingId} className="text-sm font-medium">
            {SIGNAL_HEADING[kind]} <span className="text-muted-foreground tabular-nums">({group.length})</span>
          </h3>
          <p className="text-xs text-muted-foreground">{SIGNAL_HINT[kind]}</p>
        </div>
      </div>

      <div className="flex min-w-0 flex-col items-start gap-3">
        <ul id={listId} className="flex w-full flex-wrap gap-2">
          {shown.map((signal, index) => (
            <li
              key={`${signal.filePath}:${signal.line ?? ""}:${signal.label}:${index}`}
              title={fileLocation(signal.filePath, signal.line)}
              className="flex max-w-full min-w-0 flex-col rounded-md border border-border bg-background px-2.5 py-1.5"
            >
              <span className="truncate font-mono text-sm">{signal.label}</span>
              <span className="truncate font-mono text-[11px] text-muted-foreground">
                {fileLocation(signal.filePath, signal.line)}
              </span>
            </li>
          ))}
        </ul>
        {collapsible ? (
          <button
            type="button"
            aria-expanded={expanded}
            aria-controls={listId}
            onClick={() => setExpanded((value) => !value)}
            className="text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
          >
            {expanded ? COPY.signalsShowLess : COPY.signalsShowAll(group.length)}
          </button>
        ) : null}
      </div>
    </section>
  );
}

/**
 * Detected signals as one "signal map" panel (owner feedback 2026-12-01):
 * a summary line, then one row per kind (icon, heading, count, why it matters)
 * with its items as wrapping tags. Labels and paths are plain text.
 */
export function SignalsList({ signals }: { signals: Signal[] }) {
  const groups = SIGNAL_KINDS.map((kind) => ({ kind, group: signals.filter((s) => s.kind === kind) })).filter(
    (entry) => entry.group.length > 0,
  );

  return (
    <section aria-labelledby="signals-heading" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <h2 id="signals-heading" className="text-lg font-semibold">
          Detected signals
        </h2>
        {groups.length > 0 ? (
          <p className="text-sm text-muted-foreground">{COPY.signalsSummary(signals.length, groups.length)}</p>
        ) : null}
      </div>
      {signals.length === 0 ? (
        <EmptyState icon={<RadarIcon />} title={COPY.noSignals} />
      ) : (
        <div className="divide-y divide-border overflow-hidden rounded-xl border border-border bg-card">
          {groups.map(({ kind, group }) => (
            <SignalRow key={kind} kind={kind} group={group} />
          ))}
        </div>
      )}
    </section>
  );
}
