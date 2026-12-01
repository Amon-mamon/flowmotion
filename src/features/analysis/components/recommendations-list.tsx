"use client";

import {
  CalendarClockIcon,
  HandIcon,
  KeyRoundIcon,
  ListChecksIcon,
  WebhookIcon,
  type LucideIcon,
} from "lucide-react";
import { useState } from "react";

import { EmptyState } from "@/components/shared/empty-state";
import { ErrorState } from "@/components/shared/error-state";
import { Badge } from "@/components/ui/badge";
import { COPY, TRIGGER_LABEL, recommendationsFoundText } from "@/features/analysis/copy";
import { HowItWorksDisclosure } from "@/features/analysis/components/how-it-works";
import { ListSkeleton } from "@/features/analysis/components/section-states";
import { RiskBadge } from "@/features/analysis/components/risk-badge";
import { useRecommendations } from "@/features/analysis/queries";
import type { Recommendation, TriggerKind } from "@/features/analysis/schemas";
import { CategoryBadge } from "@/features/automation/components/category-badge";
import { CategoryFilter, type CategorySelection } from "@/features/automation/components/category-filter";
import { SizeBadge } from "@/features/automation/components/size-badge";
import { CATEGORY_DESCRIPTION, CATEGORY_LABEL, SIZE_LEGEND } from "@/features/automation/copy";
import { RecommendationAction } from "@/features/flows/components/recommendation-action";
import { FLOW_COPY } from "@/features/flows/copy";
import { AUTOMATION_CATEGORIES, type AutomationCategory } from "@/schemas/recommendation";

const TRIGGER_ICON: Readonly<Record<TriggerKind, LucideIcon>> = {
  webhook: WebhookIcon,
  schedule: CalendarClockIcon,
  manual: HandIcon,
};

/** One recommendation: no checkbox and no selected state (D-42); each card starts its own flow. */
function RecommendationCard({
  recommendation: rec,
  projectId,
  analysisCommitSha,
}: {
  recommendation: Recommendation;
  projectId: string;
  analysisCommitSha: string | null;
}) {
  const TriggerIcon = TRIGGER_ICON[rec.triggerKind];
  const confidence = Math.round(rec.confidence * 100);

  return (
    <li
      data-recommendation={rec.id}
      className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4"
    >
      <div className="flex flex-wrap items-center gap-2">
        <CategoryBadge category={rec.category} />
        {rec.sizeEstimate ? <SizeBadge size={rec.sizeEstimate} /> : null}
      </div>

      <div className="flex min-w-0 flex-col gap-1">
        <h4 className="text-base leading-snug font-medium">{rec.title}</h4>
        <p className="text-sm text-muted-foreground">{rec.description}</p>
        {rec.howItWorks ? <HowItWorksDisclosure howItWorks={rec.howItWorks} /> : null}
      </div>

      <div className="flex flex-wrap items-center gap-2">
        <Badge variant="outline">
          <TriggerIcon aria-hidden="true" />
          {TRIGGER_LABEL[rec.triggerKind]}
        </Badge>
        <Badge variant="outline">{confidence}% confidence</Badge>
        <RiskBadge risk={rec.riskLevel} />
      </div>

      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        <div className="flex flex-col gap-1">
          <dt className="text-muted-foreground">Required credentials</dt>
          <dd>
            {rec.requiredCredentials.length === 0 ? (
              <span>None</span>
            ) : (
              <ul className="flex flex-wrap gap-1.5">
                {rec.requiredCredentials.map((credential) => (
                  <li key={credential}>
                    <Badge variant="secondary">
                      <KeyRoundIcon aria-hidden="true" />
                      {credential}
                    </Badge>
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
        <div className="flex min-w-0 flex-col gap-1">
          <dt className="text-muted-foreground">Source files</dt>
          <dd>
            {rec.sourceFiles.length === 0 ? (
              <span>None</span>
            ) : (
              <ul className="flex flex-col gap-0.5">
                {rec.sourceFiles.map((file) => (
                  <li key={file} className="break-all font-mono text-xs">
                    {file}
                  </li>
                ))}
              </ul>
            )}
          </dd>
        </div>
      </dl>

      <p className="text-sm">
        <span className="text-muted-foreground">Why: </span>
        {rec.rationale}
      </p>

      <RecommendationAction recommendation={rec} projectId={projectId} analysisCommitSha={analysisCommitSha} />
    </li>
  );
}

/** Recommendation cards, each with its own action area, plus the helper text under the list. */
export function RecommendationsList({
  recommendations,
  projectId,
  analysisCommitSha,
}: {
  recommendations: Recommendation[];
  projectId: string;
  analysisCommitSha: string | null;
}) {
  const [selected, setSelected] = useState<CategorySelection>("all");

  if (recommendations.length === 0) {
    return (
      <EmptyState
        icon={<ListChecksIcon />}
        title={COPY.noRecommendations}
        description="The analysis did not find an automation we could build from this repository."
      />
    );
  }

  // One group per non-empty category, in AUTOMATION_CATEGORIES display order.
  const groups = AUTOMATION_CATEGORIES.map((category: AutomationCategory) => ({
    category,
    recommendations: recommendations.filter((rec) => rec.category === category),
  })).filter((group) => group.recommendations.length > 0);

  const effective =
    selected !== "all" && groups.some((group) => group.category === selected) ? selected : "all";
  const shown = effective === "all" ? groups : groups.filter((group) => group.category === effective);
  const hasSize = recommendations.some((rec) => rec.sizeEstimate !== null);

  return (
    <div className="flex flex-col gap-4">
      <CategoryFilter
        categories={groups.map((group) => ({
          category: group.category,
          count: group.recommendations.length,
        }))}
        selected={effective}
        onSelect={setSelected}
      />
      {hasSize ? (
        <p className="text-sm text-muted-foreground" data-testid="size-legend">
          {SIZE_LEGEND}
        </p>
      ) : null}

      <div className="flex flex-col gap-6">
        {shown.map((group) => (
          <section
            key={group.category}
            data-category-group={group.category}
            aria-labelledby={`recommendation-group-${group.category}`}
            className="flex flex-col gap-2"
          >
            <div className="flex flex-col gap-1">
              <h3 id={`recommendation-group-${group.category}`} className="text-base font-semibold">
                {CATEGORY_LABEL[group.category]}
              </h3>
              <p className="text-sm text-muted-foreground">{CATEGORY_DESCRIPTION[group.category]}</p>
            </div>
            <ul className="flex flex-col gap-3">
              {group.recommendations.map((rec) => (
                <RecommendationCard
                  key={rec.id}
                  recommendation={rec}
                  projectId={projectId}
                  analysisCommitSha={analysisCommitSha}
                />
              ))}
            </ul>
          </section>
        ))}
      </div>

      <p className="text-sm text-muted-foreground" data-testid="generate-helper">
        {FLOW_COPY.generateHelper}
      </p>
    </div>
  );
}

/**
 * Recommendations section with loading, empty, and error states. `showCount`
 * enables the count line (design.md, Phase 2d): only for a `done` analysis
 * with `errorCode` null, and only once the list has loaded.
 */
export function RecommendationsSection({
  projectId,
  analysisId,
  analysisCommitSha,
  showCount = false,
}: {
  projectId: string;
  analysisId: string;
  analysisCommitSha: string | null;
  showCount?: boolean;
}) {
  const recs = useRecommendations(projectId, analysisId, true);
  const countText = showCount && recs.isSuccess ? recommendationsFoundText(recs.data.recommendations.length) : null;
  return (
    <section aria-labelledby="recommendations-heading" className="flex flex-col gap-4">
      <div className="flex flex-col gap-1">
        <h2 id="recommendations-heading" className="text-lg font-semibold">
          Recommendations
        </h2>
        {countText ? (
          <p className="text-sm text-muted-foreground" data-testid="recommendations-count">
            {countText}
          </p>
        ) : null}
      </div>
      {recs.isPending ? (
        <ListSkeleton label="Loading recommendations" />
      ) : recs.isError ? (
        <ErrorState title="Could not load recommendations" error={recs.error} onRetry={() => void recs.refetch()} />
      ) : (
        <RecommendationsList
          recommendations={recs.data.recommendations}
          projectId={projectId}
          analysisCommitSha={analysisCommitSha}
        />
      )}
    </section>
  );
}
