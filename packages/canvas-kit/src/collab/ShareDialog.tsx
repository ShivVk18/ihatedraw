"use client";

import { useEffect, useState } from "react";
import { Check, Copy, Globe, Lock, Trash2, UserPlus } from "lucide-react";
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
  const [email, setEmail] = useState("");
  const [role, setRole] = useState<"EDITOR" | "VIEWER">("EDITOR");
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!open) return;
    let cancelled = false;
    (async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/drawings/${drawingId}/share`);
        if (!res.ok) throw new Error("Failed to load share settings");
        const data = (await res.json()) as ShareSettingsDTO;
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
      toast.success(visibility === "SHARED" ? "Collaborative room enabled" : "Drawing is now private");
    } catch {
      toast.error("Couldn’t update visibility");
    }
  };

  const inviteMember = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!email.trim()) return;
    try {
      const res = await fetch(`/api/drawings/${drawingId}/share`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: email.trim(), role }),
      });
      if (!res.ok) throw new Error();
      const updated = (await res.json()) as ShareSettingsDTO;
      setSettings(updated);
      setEmail("");
      toast.success("Collaborator added");
    } catch {
      toast.error("Enter a valid email address");
    }
  };

  const removeMember = async (memberId: string) => {
    try {
      const res = await fetch(`/api/drawings/${drawingId}/share`, {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ memberId }),
      });
      if (!res.ok) throw new Error();
      const updated = (await res.json()) as ShareSettingsDTO;
      setSettings(updated);
    } catch {
      toast.error("Couldn’t remove collaborator");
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
    toast.success("Invite link copied");
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle>Share &amp; Collaboration</DialogTitle>
          <DialogDescription>
            Control whether this drawing stays private to your workspace or opens as a live collaborative room.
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
                    ? "border-brand bg-brand-soft/60 text-foreground"
                    : "border-hairline hover:bg-sunken/60",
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
                    ? "border-brand bg-brand-soft/60 text-foreground"
                    : "border-hairline hover:bg-sunken/60",
                )}
              >
                <Globe className="size-4 shrink-0 text-brand-ink" />
                <div>
                  <div className="text-[13px] font-medium">Shared Room</div>
                  <div className="text-[11px] text-muted-foreground">Invite link &amp; live sync</div>
                </div>
              </button>
            </div>

            {settings.visibility === "SHARED" && (
              <>
                <div className="space-y-1.5">
                  <div className="text-[12px] font-medium">Room invite link</div>
                  <div className="flex gap-1.5">
                    <Input readOnly value={inviteUrl} className="h-8 text-[12px]" />
                    <Button type="button" size="sm" variant="outline" onClick={() => void copyInvite()}>
                      {copied ? <Check className="size-3.5 text-success" /> : <Copy className="size-3.5" />}
                      {copied ? "Copied" : "Copy"}
                    </Button>
                  </div>
                </div>

                <form onSubmit={inviteMember} className="space-y-2">
                  <div className="text-[12px] font-medium">Invite by email</div>
                  <div className="flex gap-1.5">
                    <Input
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="colleague@company.com"
                      className="h-8 flex-1 text-[12px]"
                    />
                    <select
                      aria-label="Role"
                      value={role}
                      onChange={(e) => setRole(e.target.value as "EDITOR" | "VIEWER")}
                      className="h-8 rounded-md border border-input bg-surface px-2 text-[12px]"
                    >
                      <option value="EDITOR">Editor</option>
                      <option value="VIEWER">Viewer</option>
                    </select>
                    <Button type="submit" size="sm" variant="brand">
                      <UserPlus className="size-3.5" />
                    </Button>
                  </div>
                </form>

                {settings.members.length > 0 && (
                  <div className="space-y-1.5">
                    <div className="text-[12px] font-medium text-muted-foreground">People with access</div>
                    <div className="max-h-36 space-y-1 overflow-y-auto">
                      {settings.members.map((m) => (
                        <div
                          key={m.id}
                          className="flex items-center justify-between rounded-lg border border-hairline px-2.5 py-1.5 text-[12px]"
                        >
                          <span className="truncate">{m.email}</span>
                          <div className="flex items-center gap-2">
                            <span className="rounded bg-sunken px-1.5 py-0.5 text-[10.5px] font-medium text-muted-foreground">
                              {m.role}
                            </span>
                            <button
                              type="button"
                              aria-label={`Remove ${m.email}`}
                              onClick={() => void removeMember(m.id)}
                              className="text-muted-foreground hover:text-destructive"
                            >
                              <Trash2 className="size-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </>
            )}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
