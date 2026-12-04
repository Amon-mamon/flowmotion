"use client";

import { cn } from "cn";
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
import { Button } from "@/components/ui/button";
import { COPY, TRIGGER_LABEL, recommendationsFoundText } from "@/features/analysis/copy";
import { HowItWorksDisclosure } from "@/features/analysis/components/how-it-works";
import { ListSkeleton } from "@/features/analysis/components/section-states";
import { RiskBadge } from "@/features/analysis/components/risk-badge";
import { ServicesFound } from "@/features/analysis/components/services-found";
import { useRecommendations } from "@/features/analysis/queries";
import type { Recommendation, TriggerKind } from "@/features/analysis/schemas";
import { CategoryBadge } from "@/features/automation/components/category-badge";
import { CategoryFilter, type CategorySelection } from "@/features/automation/components/category-filter";
import { ReadinessBadge } from "@/features/automation/components/readiness-badge";
import { SizeBadge } from "@/features/automation/components/size-badge";
import { CATEGORY_DESCRIPTION, CATEGORY_LABEL, SIZE_LEGEND } from "@/features/automation/copy";
import { READINESS_LABEL, readinessLine } from "@/features/automation/services";
import { RecommendationAction } from "@/features/flows/components/recommendation-action";
import { FLOW_COPY } from "@/features/flows/copy";
import { PlatformTag } from "@/features/platforms/components/platform-tag";
import { PLATFORM_UI_COPY, buildsInPlatforms, comingSoonNote } from "@/features/platforms/platforms";
import { AUTOMATION_CATEGORIES, type AutomationCategory } from "@/schemas/recommendation";
import type { DetectedService, ReadinessLevel } from "@/schemas/services";

const TRIGGER_ICON: Readonly<Record<TriggerKind, LucideIcon>> = {
  webhook: WebhookIcon,
  schedule: CalendarClockIcon,
  manual: HandIcon,
};

/** Setup filter state (design.md, Phase 3d). */
type SetupSelection = "any" | ReadinessLevel;

/** Ready cards first, otherwise API order (stable sort, design.md "Ready first"). */
function readyFirst(a: Recommendation, b: Recommendation): number {
  return Number(a.readiness.level !== "ready") - Number(b.readiness.level !== "ready");
}

/** "Builds in" line (design.md "Platforms (Phase 5a)"): supported live platforms from the server. */
function BuildsIn({ platformSupport }: { platformSupport: Recommendation["platformSupport"] }) {
  const platforms = buildsInPlatforms(platformSupport);
  if (platforms.length === 0) {
    return (
      <p className="text-sm text-muted-foreground" data-testid="builds-in">
        {PLATFORM_UI_COPY.buildsInNone}
      </p>
    );
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm" data-testid="builds-in">
      <span className="text-muted-foreground">{PLATFORM_UI_COPY.buildsIn}</span>
      {platforms.map((platform) => (
        <PlatformTag key={platform} platform={platform} />
      ))}
    </div>
  );
}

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
        <ReadinessBadge level={rec.readiness.level} />
      </div>

      <div className="flex min-w-0 flex-col gap-1">
        <h4 className="text-base leading-snug font-medium">{rec.title}</h4>
        <p className="text-sm text-muted-foreground">{rec.description}</p>
        <p className="text-sm text-muted-foreground" data-testid="readiness-line">
          {readinessLine(rec.readiness)}
        </p>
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

      <BuildsIn platformSupport={rec.platformSupport} />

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
  const [setup, setSetup] = useState<SetupSelection>("any");

  if (recommendations.length === 0) {
    return (
      <EmptyState
        icon={<ListChecksIcon />}
        title={COPY.noRecommendations}
        description="The analysis did not find an automation we could build from this repository."
      />
    );
  }

  // Readiness counts are over the whole list (design.md, Phase 3d).
  const readyCount = recommendations.filter((rec) => rec.readiness.level === "ready").length;
  const needsSetupCount = recommendations.length - readyCount;

  // Category counts are over the list after the Setup filter.
  const setupFiltered =
    setup === "any" ? recommendations : recommendations.filter((rec) => rec.readiness.level === setup);

  // One group per non-empty category, in AUTOMATION_CATEGORIES display order.
  // Inside a group ready cards come first, otherwise API order (stable sort).
  const groups = AUTOMATION_CATEGORIES.map((category: AutomationCategory) => ({
    category,
    recommendations: setupFiltered
      .filter((rec) => rec.category === category)
      .slice()
      .sort(readyFirst),
  })).filter((group) => group.recommendations.length > 0);

  // R3c-5: reset to All only when the selected category is gone from the list
  // itself. When the Setup filter hides that category, the selection stays so
  // the combined filters can show the empty state below.
  const effective =
    selected === "all" || recommendations.some((rec) => rec.category === selected) ? selected : "all";
  const shown = effective === "all" ? groups : groups.filter((group) => group.category === effective);
  const hasSize = recommendations.some((rec) => rec.sizeEstimate !== null);

  // R3d-1: keep the selected category chip visible with "(0)" while the Setup
  // filter hides its cards, so an active filter is never invisible.
  const categoryChips = AUTOMATION_CATEGORIES.flatMap((category: AutomationCategory) => {
    const group = groups.find((entry) => entry.category === category);
    if (group !== undefined) return [{ category, count: group.recommendations.length }];
    return category === effective ? [{ category, count: 0 }] : [];
  });

  const setupChips: { key: SetupSelection; label: string; count: number }[] = [
    { key: "any", label: COPY.setupFilterAny, count: recommendations.length },
    ...(readyCount > 0 ? [{ key: "ready" as const, label: READINESS_LABEL.ready, count: readyCount }] : []),
    ...(needsSetupCount > 0
      ? [{ key: "needs_setup" as const, label: READINESS_LABEL.needs_setup, count: needsSetupCount }]
      : []),
  ];

  const resetFilters = () => {
    setSelected("all");
    setSetup("any");
  };

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-col gap-2">
        <CategoryFilter
          categories={categoryChips}
          selected={effective}
          onSelect={setSelected}
        />
        <div role="group" aria-label="Filter by setup" className="flex flex-wrap items-center gap-2">
          <span className="text-sm text-muted-foreground">{COPY.setupFilterLabel}</span>
          {setupChips.map((chip) => {
            const active = chip.key === setup;
            return (
              <Button
                key={chip.key}
                type="button"
                size="sm"
                variant="outline"
                aria-pressed={active}
                data-setup-chip={chip.key}
                onClick={() => setSetup(chip.key)}
                className={cn(
                  "rounded-full",
                  active ? "border-primary text-primary" : "border-border text-muted-foreground",
                )}
              >
                {chip.label} ({chip.count})
              </Button>
            );
          })}
        </div>
      </div>
      {hasSize ? (
        <p className="text-sm text-muted-foreground" data-testid="size-legend">
          {SIZE_LEGEND}
        </p>
      ) : null}

      {shown.length === 0 ? (
        <div className="flex flex-col items-start gap-2" data-testid="filter-empty">
          <p className="text-sm text-muted-foreground">{COPY.noFilterMatch}</p>
          <Button type="button" variant="link" className="h-auto p-0" onClick={resetFilters}>
            {COPY.showAllFilters}
          </Button>
        </div>
      ) : (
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
      )}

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
  detectedServices,
  showCount = false,
}: {
  projectId: string;
  analysisId: string;
  analysisCommitSha: string | null;
  detectedServices: DetectedService[];
  showCount?: boolean;
}) {
  const recs = useRecommendations(projectId, analysisId, true);
  const countText = showCount && recs.isSuccess ? recommendationsFoundText(recs.data.recommendations.length) : null;
  const showServices = recs.isSuccess && recs.data.recommendations.length > 0;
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
        {showServices ? (
          <p className="text-sm text-muted-foreground" data-testid="platform-note">
            {comingSoonNote()}
          </p>
        ) : null}
      </div>
      {recs.isPending ? (
        <ListSkeleton label="Loading recommendations" />
      ) : recs.isError ? (
        <ErrorState title="Could not load recommendations" error={recs.error} onRetry={() => void recs.refetch()} />
      ) : (
        <>
          {showServices ? <ServicesFound services={detectedServices} /> : null}
          <RecommendationsList
            recommendations={recs.data.recommendations}
            projectId={projectId}
            analysisCommitSha={analysisCommitSha}
          />
        </>
      )}
    </section>
  );
}
