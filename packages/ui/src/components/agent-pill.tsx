import * as React from "react";
import { cn } from "../lib/utils";

/** Dark pill marking AI-agent activity: lime "agent" + optional mono status. */
export function AgentPill({
  status,
  className,
  ...props
}: React.ComponentProps<"span"> & { status?: React.ReactNode }) {
  return (
    <span
      data-slot="agent-pill"
      className={cn(
        "inline-flex h-6 shrink-0 items-center gap-1.5 rounded-full bg-ink px-2.5 font-mono text-[11px] leading-none whitespace-nowrap dark:bg-mention",
        className,
      )}
      {...props}
    >
      <span className="size-1.5 rounded-full bg-agent" aria-hidden />
      <span className="font-medium text-agent">agent</span>
      {status && <span className="text-mention-ink">{status}</span>}
    </span>
  );
}

/** Round avatar. The agent variant is ink with lime "AI". */
export function Avatar({
  name,
  agent = false,
  size = 28,
  className,
}: {
  name: string;
  agent?: boolean;
  size?: number;
  className?: string;
}) {
  const initials = agent
    ? "AI"
    : name
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((w) => w[0]!.toUpperCase())
        .join("") || "?";
  return (
    <span
      title={name}
      style={{ width: size, height: size }}
      className={cn(
        "inline-grid shrink-0 place-items-center rounded-full font-mono text-[10.5px] font-medium ring-2 ring-app select-none",
        agent ? "bg-ink text-agent dark:bg-mention" : "bg-accent-soft text-accent-hover",
        className,
      )}
    >
      <span aria-hidden>{initials}</span>
      <span className="sr-only">{name}</span>
    </span>
  );
}
