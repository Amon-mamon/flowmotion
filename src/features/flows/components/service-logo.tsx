import { NodeIcon } from "@/features/flows/components/node-icon";
import { serviceLogo } from "@/features/flows/service-logo";
import { cn } from "@/lib/utils";

/**
 * Decorative logo for a node (R2, D-112): the service's simple-icons path in
 * our own `<svg>`, monochrome in the current text colour, or the lucide icon
 * from `NodeIcon` when the type has no logo. The node name is always text.
 */
export function ServiceLogo({
  nodeType,
  className,
  fallbackClassName,
}: {
  nodeType: string;
  className?: string;
  /** Classes for the lucide fallback icon (defaults to `className`). */
  fallbackClassName?: string;
}) {
  const icon = serviceLogo(nodeType);
  if (icon === null) return <NodeIcon nodeType={nodeType} className={fallbackClassName ?? className} />;
  return (
    <svg
      viewBox="0 0 24 24"
      aria-hidden="true"
      fill="currentColor"
      focusable="false"
      data-service-logo={icon.slug}
      className={cn(className)}
    >
      <path d={icon.path} />
    </svg>
  );
}
