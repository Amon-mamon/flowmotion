import { COPY } from "@/features/analysis/copy";
import { SERVICE_ICON, serviceName } from "@/features/automation/services";
import type { DetectedService } from "@/schemas/services";

/**
 * "Services found in your app" strip (docs/design.md, Phase 3d): a muted label,
 * one tag per detected service in API order (icon, name with provider), the
 * evidence in the tag's `title`, and a one-line helper. With no services, a
 * single muted sentence. All text is plain React text.
 */
export function ServicesFound({ services }: { services: DetectedService[] }) {
  return (
    <section data-testid="services-found" aria-label={COPY.servicesFoundLabel} className="flex flex-col gap-2">
      <p className="text-sm text-muted-foreground">{COPY.servicesFoundLabel}</p>
      {services.length === 0 ? (
        <p className="text-sm text-muted-foreground">{COPY.servicesFoundEmpty}</p>
      ) : (
        <>
          <ul className="flex flex-wrap gap-2">
            {services.map((service) => {
              const Icon = SERVICE_ICON[service.credential];
              return (
                <li
                  key={`${service.credential}:${service.provider ?? ""}`}
                  title={`Found: ${service.evidence.join(", ")}`}
                  className="inline-flex items-center gap-1.5 rounded-md border border-border bg-background px-2.5 py-1 text-sm"
                >
                  <Icon aria-hidden="true" className="size-3.5 text-muted-foreground" />
                  <span>{serviceName(service.credential, service.provider)}</span>
                </li>
              );
            })}
          </ul>
          <p className="text-sm text-muted-foreground">{COPY.servicesFoundHint}</p>
        </>
      )}
    </section>
  );
}
