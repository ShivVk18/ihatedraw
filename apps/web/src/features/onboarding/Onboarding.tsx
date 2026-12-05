"use client";

import { useRef, useState, useEffect, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  BookOpen,
  Briefcase,
  Code2,
  FlaskConical,
  HelpCircle,
  Palette,
  Presentation,
  User,
  Users,
} from "lucide-react";
import { OptionCard } from "@outpost/ui/components/option-card";
import { Stepper } from "@outpost/ui/components/stepper";
import { LogoTile } from "@/workspace/components/primitives";
import { useProfile } from "@/features/profile/store";
import { FIELD_SUGGESTIONS } from "@/features/profile/fields";
import type { UseCase, UserLevel } from "@/features/profile/types";

const USES: Array<{ value: UseCase; title: string; description: string; icon: ReactNode }> = [
  { value: "study", title: "Study", description: "Notes, revision, exams", icon: <BookOpen className="size-4" /> },
  { value: "teaching", title: "Teaching", description: "Lessons and class activities", icon: <Presentation className="size-4" /> },
  { value: "research", title: "Research", description: "Papers, methods, findings", icon: <FlaskConical className="size-4" /> },
  { value: "team", title: "Work on a team", description: "Plans, decisions, tasks", icon: <Users className="size-4" /> },
  { value: "tech", title: "Software / tech", description: "Systems, flows, specs", icon: <Code2 className="size-4" /> },
  { value: "business", title: "Business", description: "Strategy, customers, pitches", icon: <Briefcase className="size-4" /> },
  { value: "design", title: "Design", description: "Ideas, flows, moodboards", icon: <Palette className="size-4" /> },
  { value: "personal", title: "Personal", description: "Trips, goals, life plans", icon: <User className="size-4" /> },
  { value: "other", title: "Something else", description: "A bit of everything", icon: <HelpCircle className="size-4" /> },
];

const LEVELS: Array<{ value: UserLevel; title: string; description: string }> = [
  { value: "school", title: "School", description: "Simple words, step by step" },
  { value: "college", title: "College", description: "Clear, with the right terms" },
  { value: "professional", title: "Working", description: "Straight to the point" },
];

const LANGUAGES: Array<{ value: string; title: string; description: string }> = [
  { value: "en", title: "English", description: "English" },
  { value: "hi", title: "हिन्दी", description: "Hindi" },
  { value: "hi-Latn", title: "Hinglish", description: "Hindi in English letters" },
];

const TOTAL = 4;

export function Onboarding() {
  const router = useRouter();
  const profile = useProfile((s) => s.profile);
  const update = useProfile((s) => s.update);
  const [step, setStep] = useState(1);
  const [name, setName] = useState(profile.displayName ?? "");
  const [useCase, setUseCase] = useState<UseCase | null>(profile.useCase);
  const [field, setField] = useState(profile.field ?? "");
  const [level, setLevel] = useState<UserLevel | null>(profile.level);
  const [language, setLanguage] = useState(profile.language || "en");
  const [otherLanguage, setOtherLanguage] = useState("");
  const [busy, setBusy] = useState(false);
  const headingRef = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    headingRef.current?.focus();
  }, [step]);

  const finish = async () => {
    setBusy(true);
    const lang = language === "other" ? otherLanguage.trim() || "en" : language;
    await update({
      displayName: name.trim() || null,
      useCase,
      field: field.trim() || null,
      level,
      language: lang,
      onboarded: true,
    });
    router.replace("/");
  };

  const next = () => (step < TOTAL ? setStep(step + 1) : void finish());
  const back = () => setStep(Math.max(1, step - 1));
  const suggestions = FIELD_SUGGESTIONS[useCase ?? "other"];

  return (
    <main className="min-h-dvh bg-app px-4 py-6 sm:px-6">
      <div className="mx-auto flex w-full max-w-[720px] flex-col gap-6">
        <div className="flex items-center justify-between">
          <LogoTile />
          <button
            type="button"
            onClick={() => void finish()}
            className="h-9 rounded-full px-3.5 text-[13px] font-medium text-ink-3 hover:bg-panel hover:text-ink"
          >
            Skip setup
          </button>
        </div>
        <Stepper step={step} total={TOTAL} />

        <form
          className="rounded-[var(--radius-panel)] border border-border bg-panel p-5 shadow-card animate-rise sm:p-8"
          onSubmit={(e) => {
            e.preventDefault();
            next();
          }}
        >
          {step === 1 && (
            <fieldset>
              <legend className="contents">
                <h1 ref={headingRef} tabIndex={-1} className="type-page text-ink outline-none">
                  What do you mostly use Outpost for?
                </h1>
              </legend>
              <p className="mt-2 text-[14px] text-ink-3">This sets your starting words and suggestions. You can change it any time.</p>
              <div className="mt-6 grid grid-cols-1 gap-2.5 min-[480px]:grid-cols-2 lg:grid-cols-3">
                {USES.map((u) => (
                  <OptionCard key={u.value} name="useCase" {...u} checked={useCase === u.value} onChange={(v) => setUseCase(v as UseCase)} />
                ))}
              </div>
              <label className="mt-6 block max-w-sm">
                <span className="text-[13px] font-medium text-ink-2">What should we call you? (optional)</span>
                <input
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={40}
                  autoComplete="given-name"
                  className="mt-1.5 h-11 w-full rounded-[12px] border border-border-strong bg-panel px-3.5 text-[14px] text-ink outline-none focus-visible:border-accent"
                />
              </label>
            </fieldset>
          )}

          {step === 2 && (
            <fieldset>
              <legend className="contents">
                <h1 ref={headingRef} tabIndex={-1} className="type-page text-ink outline-none">
                  Which field?
                </h1>
              </legend>
              <p className="mt-2 text-[14px] text-ink-3">Outpost uses your field’s own words and diagrams.</p>
              <label className="mt-6 block">
                <span className="sr-only">Your field</span>
                <input
                  value={field}
                  onChange={(e) => setField(e.target.value)}
                  maxLength={60}
                  placeholder="For example: Biology, Commerce, Law"
                  className="h-12 w-full rounded-[12px] border border-border-strong bg-panel px-4 text-[15px] text-ink outline-none placeholder:text-ink-4 focus-visible:border-accent"
                />
              </label>
              <ul className="mt-4 flex flex-wrap gap-2" aria-label="Suggestions">
                {suggestions.map((s) => (
                  <li key={s}>
                    <button
                      type="button"
                      aria-pressed={field === s}
                      onClick={() => setField(s)}
                      className={
                        field === s
                          ? "h-9 rounded-full bg-ink px-3.5 text-[13px] font-medium text-panel"
                          : "h-9 rounded-full border border-border bg-panel px-3.5 text-[13px] font-medium text-ink-2 shadow-card hover:text-ink"
                      }
                    >
                      {s}
                    </button>
                  </li>
                ))}
              </ul>
            </fieldset>
          )}

          {step === 3 && (
            <fieldset>
              <legend className="contents">
                <h1 ref={headingRef} tabIndex={-1} className="type-page text-ink outline-none">
                  Where are you at?
                </h1>
              </legend>
              <p className="mt-2 text-[14px] text-ink-3">Outpost explains things at your level.</p>
              <div className="mt-6 grid grid-cols-1 gap-2.5 min-[480px]:grid-cols-3">
                {LEVELS.map((l) => (
                  <OptionCard key={l.value} name="level" {...l} checked={level === l.value} onChange={(v) => setLevel(v as UserLevel)} />
                ))}
              </div>
            </fieldset>
          )}

          {step === 4 && (
            <fieldset>
              <legend className="contents">
                <h1 ref={headingRef} tabIndex={-1} className="type-page text-ink outline-none">
                  Which language?
                </h1>
              </legend>
              <p className="mt-2 text-[14px] text-ink-3">Outpost answers in the language you write in. This is your default.</p>
              <div className="mt-6 grid grid-cols-1 gap-2.5 min-[480px]:grid-cols-2">
                {[...LANGUAGES, { value: "other", title: "Other", description: "Type your language" }].map((l) => (
                  <OptionCard key={l.value} name="language" {...l} checked={language === l.value} onChange={setLanguage} />
                ))}
              </div>
              {language === "other" && (
                <label className="mt-4 block max-w-sm">
                  <span className="text-[13px] font-medium text-ink-2">Your language</span>
                  <input
                    value={otherLanguage}
                    onChange={(e) => setOtherLanguage(e.target.value)}
                    maxLength={35}
                    placeholder="For example: Tamil"
                    className="mt-1.5 h-11 w-full rounded-[12px] border border-border-strong bg-panel px-3.5 text-[14px] text-ink outline-none focus-visible:border-accent"
                  />
                </label>
              )}
            </fieldset>
          )}

          <div className="sticky bottom-0 mt-8 flex items-center justify-between gap-3 bg-panel pt-2">
            <button
              type="button"
              onClick={back}
              disabled={step === 1}
              className="h-10 rounded-full px-4 text-[13.5px] font-medium text-ink-2 hover:bg-hover disabled:invisible"
            >
              Back
            </button>
            <div className="flex items-center gap-2">
              <button type="button" onClick={next} className="h-10 rounded-full px-4 text-[13.5px] font-medium text-ink-3 hover:bg-hover hover:text-ink">
                Skip
              </button>
              <button
                type="submit"
                disabled={busy}
                className="h-10 rounded-full bg-accent px-5 text-[13.5px] font-semibold text-white transition-colors duration-150 hover:bg-accent-hover disabled:opacity-60"
              >
                {step === TOTAL ? "Start" : "Continue"}
              </button>
            </div>
          </div>
        </form>
      </div>
    </main>
  );
}
