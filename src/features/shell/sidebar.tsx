"use client";

import {
  LayoutDashboardIcon,
  PanelLeftCloseIcon,
  PanelLeftOpenIcon,
  PlugIcon,
  SettingsIcon,
  WorkflowIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useSyncExternalStore } from "react";

import { FlowMark } from "@/components/shared/flow-mark";
import { Wordmark } from "@/components/shared/wordmark";
import { UserMenu } from "@/features/shell/user-menu";
import { cn } from "@/lib/utils";

const items = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboardIcon },
  { href: "/flows", label: "Flows", icon: WorkflowIcon },
  { href: "/integrations", label: "Integrations", icon: PlugIcon },
  { href: "/settings", label: "Settings", icon: SettingsIcon },
] as const;

export const SIDEBAR_COPY = {
  collapse: "Collapse sidebar",
  expand: "Expand sidebar",
} as const;

/**
 * Shortcut label for the toggle title. The server (and the hydrating first
 * render) says "Ctrl+B"; macOS is read once the client store is consulted.
 */
function subscribeToPlatform(): () => void {
  return () => {};
}

const isMacPlatform = () => /Mac|iPhone|iPad/.test(navigator.platform);
const serverIsMac = () => false;

function useShortcutLabel(): string {
  const isMac = useSyncExternalStore(subscribeToPlatform, isMacPlatform, serverIsMac);
  return isMac ? "⌘B" : "Ctrl+B";
}

export interface SidebarContentProps {
  onNavigate?: () => void;
  /** Desktop only: icon rail instead of the full sidebar. */
  collapsed?: boolean;
  /** Desktop only: shows the collapse/expand toggle when given. */
  onToggleCollapsed?: () => void;
}

function Header({ collapsed, onToggleCollapsed }: Pick<SidebarContentProps, "collapsed" | "onToggleCollapsed">) {
  const shortcut = useShortcutLabel();
  if (collapsed && onToggleCollapsed) {
    // Collapsed: the Flow Motion mark is the toggle; on hover or focus it turns into the expand icon.
    return (
      <div className="flex h-14 items-center justify-center">
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-label={SIDEBAR_COPY.expand}
          aria-expanded={false}
          title={`${SIDEBAR_COPY.expand} (${shortcut})`}
          className="group relative flex size-10 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <FlowMark className="transition-opacity group-hover:opacity-0 group-focus-visible:opacity-0" />
          <PanelLeftOpenIcon
            aria-hidden="true"
            className="absolute size-4 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100"
          />
        </button>
      </div>
    );
  }
  return (
    <div className="flex h-14 items-center justify-between gap-2 px-4">
      <Wordmark href="/dashboard" />
      {onToggleCollapsed ? (
        <button
          type="button"
          onClick={onToggleCollapsed}
          aria-label={SIDEBAR_COPY.collapse}
          aria-expanded={true}
          title={`${SIDEBAR_COPY.collapse} (${shortcut})`}
          className="flex size-8 items-center justify-center rounded-lg text-muted-foreground outline-none hover:bg-sidebar-accent hover:text-foreground focus-visible:ring-3 focus-visible:ring-ring/50"
        >
          <PanelLeftCloseIcon aria-hidden="true" className="size-4" />
        </button>
      ) : null}
    </div>
  );
}

export function SidebarContent({ onNavigate, collapsed = false, onToggleCollapsed }: SidebarContentProps) {
  const pathname = usePathname();

  return (
    <div className="flex h-full flex-col">
      <Header collapsed={collapsed} onToggleCollapsed={onToggleCollapsed} />
      <nav aria-label="Main" className="flex flex-1 flex-col gap-1 px-2 py-2">
        {items.map(({ href, label, icon: Icon }) => {
          const active = pathname === href || pathname.startsWith(`${href}/`);
          return (
            <Link
              key={href}
              href={href}
              onClick={onNavigate}
              aria-current={active ? "page" : undefined}
              title={collapsed ? label : undefined}
              className={cn(
                "flex h-10 items-center gap-3 rounded-lg px-3 text-sm font-medium text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-foreground",
                collapsed && "justify-center px-0",
                active && "bg-sidebar-accent text-foreground",
              )}
            >
              <Icon aria-hidden="true" className={cn("size-4 shrink-0", active && "text-primary")} />
              <span className={cn(collapsed && "sr-only")}>{label}</span>
            </Link>
          );
        })}
      </nav>
      <div className="border-t border-sidebar-border p-2">
        <UserMenu onNavigate={onNavigate} compact={collapsed} />
      </div>
    </div>
  );
}
