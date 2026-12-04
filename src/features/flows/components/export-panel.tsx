"use client";

import { InfoIcon } from "lucide-react";
import { useState } from "react";
import type { ReactNode } from "react";

import { Button } from "@/components/ui/button";
import { ExportReviewDialog } from "@/features/flows/components/export-review-dialog";
import { FLOW_COPY, importNotVerifiedText, usedByText } from "@/features/flows/copy";
import type { FlowDetail, SetupChecklist } from "@/features/flows/schemas";
import { PLATFORM_COPY } from "@/features/platforms/platforms";
import { PLATFORM_LABELS, isLivePlatform } from "@/schemas/platform";

const EMPTY_CHECKLIST: SetupChecklist = { credentials: [], placeholders: [], warnings: [] };

function Group({ id, title, children }: { id: string; title: string; children: ReactNode }) {
  return (
    <div className="flex flex-col gap-2" data-checklist={id}>
      <h4 id={`export-${id}`} className="text-sm font-medium">
        {title}
      </h4>
      {children}
    </div>
  );
}

/**
 * Export panel (design.md): the setup checklist built by the compiler, the
 * "not yet verified" notice, and the "Review before export" button that opens
 * the review dialog. Shown for `ready` flows only. Flow Motion exports flows;
 * it does not run them.
 */
export function ExportPanel({
  flow,
}: {
  flow: Pick<
    FlowDetail,
    "id" | "platform" | "checklist" | "importVerified" | "n8nVersion" | "explanation" | "readiness" | "setupGuide" | "latestTestRun"
  >;
}) {
  const checklist = flow.checklist ?? EMPTY_CHECKLIST;
  const [reviewOpen, setReviewOpen] = useState(false);
  // Phase 5a (OC-27): copy by platform; a platform that is not live (not expected) cannot export.
  const copy = isLivePlatform(flow.platform) ? PLATFORM_COPY[flow.platform] : null;
  const label = PLATFORM_LABELS[flow.platform];

  return (
    <section
      aria-labelledby="export-heading"
      className="flex flex-col gap-5 rounded-xl border border-border bg-card p-5"
    >
      <div className="flex flex-col gap-1">
        <h2 id="export-heading" className="text-lg font-semibold">
          {copy?.exportHeading ?? `Export to ${label}`}
        </h2>
        <h3 className="text-sm text-muted-foreground">{FLOW_COPY.exportSubheading}</h3>
      </div>

      <Group id="credentials" title={FLOW_COPY.credentialsHeading}>
        {checklist.credentials.length === 0 ? (
          <p className="text-sm text-muted-foreground">{FLOW_COPY.noCredentials}</p>
        ) : (
          <ul aria-labelledby="export-credentials" className="flex flex-col gap-1.5 text-sm">
            {checklist.credentials.map((credential) => {
              const usedBy = usedByText(credential.usedBy);
              return (
                <li key={credential.name}>
                  {credential.name}
                  {usedBy === null ? null : `, ${usedBy}`}
                </li>
              );
            })}
          </ul>
        )}
      </Group>

      <Group id="placeholders" title={FLOW_COPY.placeholdersHeading}>
        {checklist.placeholders.length === 0 ? (
          <p className="text-sm text-muted-foreground">{FLOW_COPY.noPlaceholders}</p>
        ) : (
          <ul aria-labelledby="export-placeholders" className="flex flex-col gap-1.5 text-sm">
            {checklist.placeholders.map((placeholder) => {
              const usedBy = usedByText(placeholder.usedBy);
              return (
                <li key={placeholder.name}>
                  <span className="font-mono text-xs break-all">{placeholder.name}</span>
                  {usedBy === null ? null : (
                    <>
                      {" "}
                      <span className="text-muted-foreground">{usedBy}</span>
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </Group>

      <Group id="warnings" title={FLOW_COPY.warningsHeading}>
        <ul aria-labelledby="export-warnings" className="flex list-disc flex-col gap-1.5 pl-5 text-sm">
          {checklist.warnings.map((warning) => (
            <li key={warning}>{warning}</li>
          ))}
        </ul>
      </Group>

      {flow.importVerified ? null : (
        <div
          role="note"
          data-notice="import-not-verified"
          className="flex items-start gap-2 rounded-lg border border-border bg-background p-3 text-sm"
        >
          <InfoIcon aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
          <p>{importNotVerifiedText(flow.n8nVersion)}</p>
        </div>
      )}

      {copy === null ? (
        <p className="text-sm text-muted-foreground" data-notice="export-coming-soon">
          {`Export for ${label} is coming soon.`}
        </p>
      ) : (
        <>
          <div className="flex flex-col gap-2">
            <Button type="button" size="lg" className="w-full sm:w-fit" onClick={() => setReviewOpen(true)}>
              {FLOW_COPY.reviewBeforeExport}
            </Button>
          </div>

          <ExportReviewDialog open={reviewOpen} onOpenChange={setReviewOpen} flow={flow} />
        </>
      )}
    </section>
  );
}
