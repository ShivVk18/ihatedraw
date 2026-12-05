"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Globe, Lock } from "lucide-react";
import { toast } from "sonner";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@outpost/ui/components/dialog";
import { Button } from "@outpost/ui/components/button";
import { Input } from "@outpost/ui/components/input";
import type { ShareSettingsDTO } from "@outpost/core/contracts";

/** TODO(agent/infra merge): `ShareSettingsDTO.shareRole` from @outpost/core. */
type ShareRole = "EDITOR" | "COMMENTER" | "VIEWER";
import { cn } from "@outpost/ui/lib/utils";

export interface ShareDialogProps {
  open: boolean;
  drawingId: string;
  onOpenChange: (open: boolean) => void;
  onVisibilityChange?: (visibility: "PRIVATE" | "SHARED") => void;
}

export function ShareDialog({ open, drawingId, onOpenChange, onVisibilityChange }: ShareDialogProps) {
  const [settings, setSettings] = useState<ShareSettingsDTO | null>(null);
  const [loading, setLoading] = useState(false);
  const [linkRole, setLinkRole] = useState<ShareRole>("EDITOR");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/drawings/${drawingId}/share`);
        if (!res.ok) throw new Error("Failed to load share settings");
        const data = (await res.json()) as ShareSettingsDTO & { shareRole?: ShareRole };
        if (data.shareRole) setLinkRole(data.shareRole);
        if (!cancelled) setSettings(data);
      } catch {
        toast.error("Couldn’t load sharing settings");
      } finally {
        if (!cancelled) setLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [open, drawingId]);

  const setVisibility = async (visibility: "PRIVATE" | "SHARED") => {
    try {
      const res = await fetch(`/api/drawings/${drawingId}/share`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ visibility }),
      });
      if (!res.ok) throw new Error();
      const updated = (await res.json()) as ShareSettingsDTO;
      setSettings(updated);
      onVisibilityChange?.(updated.visibility);
      toast.success(visibility === "SHARED" ? "Link sharing is on" : "This board is private");
    } catch {
      toast.error("Couldn’t update visibility");
    }
  };

  /** Link role (C's `shareRole`): what someone opening the link can do. */
  const setShareRole = async (shareRole: ShareRole) => {
    try {
      const res = await fetch(`/api/drawings/${drawingId}/share`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ shareRole }),
      });
      if (!res.ok) throw new Error();
      setSettings((await res.json()) as ShareSettingsDTO);
      setLinkRole(shareRole);
    } catch {
      toast.error("Couldn’t change what people with the link can do");
    }
  };

  const inviteUrl =
    settings?.shareToken && typeof window !== "undefined"
      ? `${window.location.origin}/d/${drawingId}?invite=${settings.shareToken}`
      : "";

  const copyInvite = async () => {
    if (!inviteUrl) return;
    await navigator.clipboard.writeText(inviteUrl);
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
    toast.success("Link copied");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share</DialogTitle>
          <DialogDescription>
            Keep this board private, or share a link so others can open it and work on it live.
          </DialogDescription>
        </DialogHeader>

        {loading && !settings ? (
          <div className="py-6 text-center text-[13px] text-muted-foreground">Loading…</div>
        ) : settings ? (
          <div className="space-y-4">
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => void setVisibility("PRIVATE")}
                className={cn(
                  "flex items-center gap-2 rounded-xl border p-3 text-left transition-colors",
                  settings.visibility === "PRIVATE"
                    ? "border-accent bg-accent-soft/60 text-foreground"
                    : "border-border hover:bg-muted/60",
                )}
              >
                <Lock className="size-4 shrink-0 text-muted-foreground" />
                <div>
                  <div className="text-[13px] font-medium">Private</div>
                  <div className="text-[11px] text-muted-foreground">Only you</div>
                </div>
              </button>
              <button
                type="button"
                onClick={() => void setVisibility("SHARED")}
                className={cn(
                  "flex items-center gap-2 rounded-xl border p-3 text-left transition-colors",
                  settings.visibility === "SHARED"
                    ? "border-accent bg-accent-soft/60 text-foreground"
                    : "border-border hover:bg-muted/60",
                )}
              >
                <Globe className="size-4 shrink-0 text-accent-hover" />
                <div>
                  <div className="text-[13px] font-medium">Anyone with the link</div>
                  <div className="text-[11px] text-muted-foreground">Live, with a share link</div>
                </div>
              </button>
            </div>

            {settings.visibility === "SHARED" && (
              <>
                <div className="space-y-1.5">
                  <div className="text-[12px] font-medium">Share link</div>
                  <div className="flex gap-1.5">
                    <Input readOnly value={inviteUrl} className="h-8 text-[12px]" />
                    <Button type="button" size="sm" variant="outline" onClick={() => void copyInvite()}>
                      {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
                      {copied ? "Copied" : "Copy"}
                    </Button>
                  </div>
                </div>

                <label className="flex items-center justify-between gap-3 text-[12px] font-medium">
                  People with the link
                  <select
                    aria-label="People with the link"
                    value={linkRole}
                    onChange={(e) => void setShareRole(e.target.value as ShareRole)}
                    className="h-8 rounded-md border border-input bg-panel px-2 text-[12px] font-normal"
                  >
                    <option value="EDITOR">Can edit</option>
                    <option value="COMMENTER">Can comment</option>
                    <option value="VIEWER">Can view</option>
                  </select>
                </label>
              </>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
