"use client";

import { RadarIcon } from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { COPY, SIGNAL_HEADING, fileLocation } from "@/features/analysis/copy";
import { SIGNAL_KINDS, type Signal } from "@/features/analysis/schemas";

/** Groups longer than this start collapsed (owner feedback 2026-12-01). */
export const SIGNAL_GROUP_PREVIEW = 6;

function SignalGroup({ kind, group }: { kind: Signal["kind"]; group: Signal[] }) {
  const [expanded, setExpanded] = useState(false);
  const headingId = `signals-${kind}`;
  const collapsible = group.length > SIGNAL_GROUP_PREVIEW;
  const shown = collapsible && !expanded ? group.slice(0, SIGNAL_GROUP_PREVIEW) : group;
  return (
    <section
      aria-labelledby={headingId}
      data-signal-group={kind}
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
    >
      <h3 id={headingId} className="text-sm font-medium">
        {SIGNAL_HEADING[kind]} <span className="text-muted-foreground">({group.length})</span>
      </h3>
      <ul className="flex flex-col gap-2">
        {shown.map((signal, index) => (
          <li key={`${signal.filePath}:${signal.line ?? ""}:${signal.label}:${index}`} className="flex min-w-0 flex-col">
            <span className="break-all font-mono text-sm">{signal.label}</span>
            <span className="break-all font-mono text-xs text-muted-foreground">
              {fileLocation(signal.filePath, signal.line)}
            </span>
          </li>
        ))}
      </ul>
      {collapsible ? (
        <button
          type="button"
          aria-expanded={expanded}
          onClick={() => setExpanded((v) => !v)}
          className="self-start text-sm text-muted-foreground underline-offset-4 hover:text-foreground hover:underline"
        >
          {expanded ? COPY.signalsShowLess : COPY.signalsShowAll(group.length)}
        </button>
      ) : null}
    </section>
  );
}

/** Detected signals grouped by kind (design.md headings). Labels and paths are plain text. */
export function SignalsList({ signals }: { signals: Signal[] }) {
  return (
    <section aria-labelledby="signals-heading" className="flex flex-col gap-4">
      <h2 id="signals-heading" className="text-lg font-semibold">
        Detected signals
      </h2>
      {signals.length === 0 ? (
        <EmptyState icon={<RadarIcon />} title={COPY.noSignals} />
      ) : (
        <div className="grid items-start gap-4 md:grid-cols-2">
          {SIGNAL_KINDS.map((kind) => {
            const group = signals.filter((s) => s.kind === kind);
            if (group.length === 0) return null;
            return <SignalGroup key={kind} kind={kind} group={group} />;
          })}
        </div>
      )}
    </section>
  );
}
