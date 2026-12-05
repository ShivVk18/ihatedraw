"use client";

import { useProfile } from "./store";
import { USE_CASES, USER_LEVELS, type UseCase, type UserLevel } from "./types";

const USE_LABEL: Record<UseCase, string> = {
  study: "Study",
  teaching: "Teaching",
  research: "Research",
  team: "Work on a team",
  tech: "Software / tech",
  business: "Business",
  design: "Design",
  personal: "Personal",
  other: "Something else",
};
const LEVEL_LABEL: Record<UserLevel, string> = { school: "School", college: "College", professional: "Working" };
const LANGS: Array<[string, string]> = [
  ["en", "English"],
  ["hi", "हिन्दी (Hindi)"],
  ["hi-Latn", "Hinglish"],
];

const control =
  "h-9 w-full rounded-[10px] border border-border-strong bg-panel px-3 text-[13.5px] text-ink outline-none focus-visible:border-accent";

function Row({ title, description, children }: { title: string; description: string; children: React.ReactNode }) {
  return (
    <div className="grid gap-3 border-b border-border py-5 last:border-0 sm:grid-cols-[minmax(0,1fr)_280px] sm:items-center">
      <div>
        <div className="text-[14px] font-medium text-ink">{title}</div>
        <p className="mt-0.5 text-[12.5px] text-ink-3">{description}</p>
      </div>
      <div>{children}</div>
    </div>
  );
}

/** Settings → "You": everything onboarding asked, editable. */
export function ProfileSettings() {
  const profile = useProfile((s) => s.profile);
  const update = useProfile((s) => s.update);
  const langKnown = LANGS.some(([v]) => v === profile.language);

  return (
    <section aria-labelledby="settings-you" className="mb-6 rounded-lg bg-panel px-5 ring-1 ring-border">
      <h2 id="settings-you" className="type-section pt-5 text-ink">
        You
      </h2>
      <Row title="Name" description="Used in greetings. Optional.">
        <input
          aria-label="Name"
          defaultValue={profile.displayName ?? ""}
          maxLength={40}
          onBlur={(e) => void update({ displayName: e.target.value.trim() || null })}
          className={control}
        />
      </Row>
      <Row title="What you use Outpost for" description="Sets your starting words, headline and suggestions.">
        <select
          aria-label="What you use Outpost for"
          value={profile.useCase ?? ""}
          onChange={(e) => void update({ useCase: (e.target.value || null) as UseCase | null })}
          className={control}
        >
          <option value="">Not set</option>
          {USE_CASES.map((u) => (
            <option key={u} value={u}>
              {USE_LABEL[u]}
            </option>
          ))}
        </select>
      </Row>
      <Row title="Field" description="Outpost uses your field’s words and diagrams.">
        <input
          aria-label="Field"
          defaultValue={profile.field ?? ""}
          maxLength={60}
          placeholder="For example: Biology"
          onBlur={(e) => void update({ field: e.target.value.trim() || null })}
          className={control}
        />
      </Row>
      <Row title="Level" description="How Outpost explains things.">
        <select
          aria-label="Level"
          value={profile.level ?? ""}
          onChange={(e) => void update({ level: (e.target.value || null) as UserLevel | null })}
          className={control}
        >
          <option value="">Not set</option>
          {USER_LEVELS.map((l) => (
            <option key={l} value={l}>
              {LEVEL_LABEL[l]}
            </option>
          ))}
        </select>
      </Row>
      <Row title="Language" description="Outpost answers in the language you write in; this is the default.">
        <select aria-label="Language" value={profile.language} onChange={(e) => void update({ language: e.target.value })} className={control}>
          {LANGS.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
          {!langKnown && <option value={profile.language}>{profile.language}</option>}
        </select>
      </Row>
      <Row title="Use technical words" description="Shows Spec, Node, Edge and Tickets instead of Doc, Box, Arrow and Checklist.">
        <label className="flex items-center gap-2.5 text-[13.5px] text-ink-2">
          <input
            type="checkbox"
            checked={profile.technicalWords}
            onChange={(e) => void update({ technicalWords: e.target.checked })}
            className="size-4 accent-[var(--accent)]"
          />
          Technical words
        </label>
      </Row>
    </section>
  );
}
