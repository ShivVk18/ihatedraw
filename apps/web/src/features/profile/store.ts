"use client";

import { create } from "zustand";
import { getMe, updateProfile } from "./profile-client";
import { setLocalDbUser } from "@/local/db";
import { EMPTY_PROFILE, USE_CASE_TO_MODE, type UpdateProfileInput, type UserProfileDTO } from "./types";
import type { BoardMode } from "@sketchdoc/ui/labels";

interface ProfileState {
  status: "idle" | "loading" | "ready" | "error";
  userId: string | null;
  profile: UserProfileDTO;
  load(): Promise<void>;
  update(input: UpdateProfileInput): Promise<void>;
}

export const useProfile = create<ProfileState>((set, get) => ({
  status: "idle",
  userId: null,
  profile: EMPTY_PROFILE,
  load: async () => {
    if (get().status === "loading" || get().status === "ready") return;
    set({ status: "loading" });
    try {
      const me = await getMe();
      set({ status: "ready", userId: me.id, profile: me.profile });
      void setLocalDbUser(me.id);
    } catch {
      set({ status: "error" });
    }
  },
  update: async (input) => {
    const optimistic = { ...get().profile, ...input };
    set({ profile: optimistic as UserProfileDTO });
    const saved = await updateProfile(input);
    set({ profile: saved });
  },
}));

/** Board mode: the board's own mode, else the profile's use case, else personal (plain words). */
export function resolveMode(profile: UserProfileDTO, boardMode?: BoardMode | null): BoardMode {
  return boardMode ?? (profile.useCase ? USE_CASE_TO_MODE[profile.useCase] : "personal");
}

export function useMode(boardMode?: BoardMode | null): { mode: BoardMode; technical: boolean } {
  const profile = useProfile((s) => s.profile);
  return { mode: resolveMode(profile, boardMode), technical: profile.technicalWords };
}
