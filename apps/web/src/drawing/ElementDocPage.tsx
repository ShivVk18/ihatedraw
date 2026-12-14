"use client";

/**
 * The page behind one canvas element. Selecting an element opens it in the
 * doc panel: why it is there, what it connects to, and free-form blocks.
 */
import { useEffect, useMemo, useRef, useState, type KeyboardEvent } from "react";
import { ArrowLeft, Loader2, Sparkles } from "lucide-react";
import type { CanvasElement } from "@sketchdoc/core/canvas-types";
import { createGeminiTransport } from "@sketchdoc/ai/diagram";
import { useLabels } from "@sketchdoc/ui/labels";
import { cn } from "@sketchdoc/ui/lib/utils";
import { MonoLabel } from "@sketchdoc/ui/components/mono-label";
import { useProfile } from "@/features/profile/store";
import { useComposer } from "@/features/composer/store";
import { classifyGenerationError, describeGenerationError } from "@/features/composer/errors";
import { EXPLAIN_MODEL, EXPLAIN_STALL_MS, explainElement } from "@/features/composer/explain-element";
import { notify } from "@/lib/notifications";
import { BlockEditor, GrowingText, useDraft } from "./BlockEditor";
import {
  docOwner,
  elementFacts,
  newBlock,
  hasContent,
  readBlocks,
  readWhy,
  whyFromBoard,
  type DocBlock,
  type DocLink,
  type ElementDocPatch,
  type ElementFacts,
} from "./element-doc";

export interface ElementDocPageProps {
  element: CanvasElement;
  elements: readonly CanvasElement[];
  boardTitle: string;
  /** Outline number ("1.2"), when the element has one. */
  sectionNumber?: string;
  readOnly: boolean;
  onOpen: (id: string) => void;
  onBack: () => void;
  /** Gets the element's current state, so late answers never overwrite newer text. */
  onPatch: (id: string, patch: (current: CanvasElement) => ElementDocPatch) => void;
}

export function ElementDocPage({ element, elements, boardTitle, sectionNumber, readOnly, onOpen, onBack, onPatch }: ElementDocPageProps) {
  const labels = useLabels();
  const facts = useMemo(() => elementFacts(element, elements), [element, elements]);
  const blocks = useMemo(() => readBlocks(element), [element]);
  const why = useDraft(readWhy(element), (value) => onPatch(element.id, () => ({ why: value })));
  const boardWhy = whyFromBoard(facts);
  const { writing, preview, write } = useExplain({ facts, elements, boardTitle, onPatch });

  // The canvas listens for shortcuts on the window: Backspace here must not
  // delete the selected card, and letters must not switch tools.
  const guardKeys = (e: KeyboardEvent) => {
    if (e.metaKey || e.ctrlKey) return;
    e.stopPropagation();
    if (e.key !== "Escape") return;
    if (e.target === e.currentTarget) onBack();
    else (e.currentTarget as HTMLElement).focus();
  };

  return (
    <article
      tabIndex={-1}
      aria-label={facts.title}
      data-testid="element-doc"
      onKeyDown={guardKeys}
      className="min-h-full outline-none animate-in fade-in-0 duration-150 focus-visible:shadow-none focus-visible:outline-none"
    >
      <button
        type="button"
        onClick={onBack}
        className="-ml-2 inline-flex h-7 items-center gap-1.5 rounded-full px-2 font-mono text-[11.5px] text-ink-3 transition-colors hover:bg-muted hover:text-ink"
      >
        <ArrowLeft className="size-3.5" strokeWidth={1.75} /> All {labels.t("doc.name").toLowerCase()}
      </button>

      <header className="mt-4 flex items-start gap-3.5">
        <ShapeMark element={element} />
        <div className="min-w-0 flex-1">
          <MonoLabel tone="faint">
            {sectionNumber ? `§${sectionNumber} · ` : ""}
            {facts.typeLabel}
            {facts.byAgent ? " · drawn by AI" : ""}
          </MonoLabel>
          <h2 className="mt-1 text-[26px] leading-[1.15] font-semibold tracking-[-0.025em] break-words text-ink text-balance">{facts.title}</h2>
        </div>
      </header>

      <section aria-labelledby="element-why" className="relative mt-6 overflow-hidden rounded-[16px] bg-accent-soft py-4 pr-4 pl-5">
        <span aria-hidden className="hatch absolute inset-y-0 left-0 w-1.5" />
        <div className="flex min-h-7 items-center justify-between gap-2">
          <h3 id="element-why" className="text-[13px] font-semibold text-accent-hover">
            Why it’s here
          </h3>
          {!readOnly && !why.value && (
            <button
              type="button"
              disabled={writing}
              onClick={write}
              className="inline-flex h-7 items-center gap-1.5 rounded-full bg-panel px-2.5 text-[12px] font-medium text-ink-2 transition-colors hover:text-ink disabled:opacity-70"
            >
              {writing ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" strokeWidth={1.75} />}
              {writing ? "Writing…" : "Write with AI"}
            </button>
          )}
        </div>
        {(!readOnly || why.value) && (
          <GrowingText
            aria-labelledby="element-why"
            value={why.value}
            readOnly={readOnly}
            // The answer shows here as it arrives; typing over it keeps your own text.
            placeholder={preview || "Add the reason in your own words"}
            onChange={(e) => why.change(e.target.value)}
            onBlur={why.flush}
            className={cn("mt-1.5 text-[15px] leading-relaxed text-ink", preview && "[&_textarea]:placeholder:text-ink-2")}
          />
        )}
        {!why.value && boardWhy && (
          <p className="mt-2 text-[13.5px] leading-relaxed text-ink-2">
            <span className="text-ink-3">From the board: </span>
            {boardWhy}
          </p>
        )}
        {readOnly && !why.value && !boardWhy && <p className="mt-1.5 text-[14px] text-ink-3">No reason written yet.</p>}
      </section>

      {(facts.from.length > 0 || facts.to.length > 0) && (
        <dl className="mt-5 grid grid-cols-[88px_minmax(0,1fr)] gap-y-2 text-[13px]">
          <LinkRow label="Comes from" links={facts.from} onOpen={onOpen} />
          <LinkRow label="Leads to" links={facts.to} onOpen={onOpen} />
        </dl>
      )}

      <hr className="my-5 border-border" />
      {readOnly && !hasContent(blocks) ? (
        <p className="text-[14px] text-ink-3">Nothing written here yet.</p>
      ) : (
        <BlockEditor blocks={blocks} readOnly={readOnly} onCommit={(next) => onPatch(element.id, () => ({ blocks: next }))} />
      )}
    </article>
  );
}

function LinkRow({ label, links, onOpen }: { label: string; links: readonly DocLink[]; onOpen: (id: string) => void }) {
  if (links.length === 0) return null;
  return (
    <>
      <dt className="pt-[5px] text-ink-3">{label}</dt>
      <dd className="flex flex-wrap gap-1.5">
        {links.map((l) => (
          <button
            key={l.id}
            type="button"
            onClick={() => onOpen(l.id)}
            className="inline-flex min-h-7 max-w-full items-center gap-1.5 rounded-[9px] border border-border-strong bg-panel px-2.5 text-left font-medium text-ink transition-colors hover:border-accent hover:text-accent-hover"
          >
            <span className="truncate">{l.title}</span>
            {l.via && <span className="shrink-0 font-mono text-[11px] font-normal text-ink-4">{l.via}</span>}
          </button>
        ))}
      </dd>
    </>
  );
}

/** The element's own shape and colours, so the page is recognisably that card. */
function ShapeMark({ element: el }: { element: CanvasElement }) {
  const common = {
    fill: el.backgroundColor && el.backgroundColor !== "transparent" ? el.backgroundColor : "none",
    stroke: el.strokeColor,
    strokeWidth: 1.75,
    strokeLinejoin: "round" as const,
    strokeLinecap: "round" as const,
    ...(el.strokeStyle === "dashed" || el.type === "frame" ? { strokeDasharray: "3 3" } : {}),
  };
  const shape = () => {
    switch (el.type) {
      case "ellipse":
        return <circle cx={16} cy={16} r={10} {...common} />;
      case "diamond":
        return <path d="M16 5 27 16 16 27 5 16Z" {...common} />;
      case "triangle":
        return <path d="M16 6 27 25H5Z" {...common} />;
      case "hexagon":
        return <path d="M10 6h12l6 10-6 10H10L4 16Z" {...common} />;
      case "star":
        return <path d="m16 5 3.2 7.2 7.8.8-5.8 5.2 1.6 7.8-6.8-4-6.8 4 1.6-7.8L5 13l7.8-.8Z" {...common} />;
      case "arrow":
      case "line":
        return <path d={`M6 16h20${el.type === "arrow" ? "m-6-6 6 6-6 6" : ""}`} {...common} fill="none" />;
      case "freedraw":
        return <path d="M5 20c4-12 7-10 8-4s4 6 6 0 4-6 8-2" {...common} fill="none" />;
      case "text":
        return <path d="M8 9h16M16 9v15" {...common} fill="none" />;
      case "sticky":
        return <path d="M6 6h20v13l-7 7H6Z" {...common} />;
      default:
        return <rect x={4} y={8} width={24} height={16} rx={el.type === "pill" ? 8 : 4} {...common} />;
    }
  };
  return (
    <svg viewBox="0 0 32 32" aria-hidden className="size-11 shrink-0 rounded-[12px] bg-canvas-bg p-1.5 ring-1 ring-border">
      {shape()}
    </svg>
  );
}

/** "Write with AI": fills an empty reason, and the page body too when that is empty. */
function useExplain({
  facts,
  elements,
  boardTitle,
  onPatch,
}: {
  facts: ElementFacts;
  elements: readonly CanvasElement[];
  boardTitle: string;
  onPatch: ElementDocPageProps["onPatch"];
}) {
  const { mode } = useLabels();
  const [writing, setWriting] = useState(false);
  const [preview, setPreview] = useState("");
  const mounted = useRef(true);
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
    };
  }, []);

  const write = async () => {
    const s = useComposer.getState();
    if (!s.apiKey) {
      notify.warning("Add your Gemini key first", { id: "doc-ai-key", description: "It goes in the AI bar on the canvas." });
      s.openKeyMode();
      return;
    }
    setWriting(true);
    try {
      const otherTitles = elements
        .filter((e) => !e.isDeleted && e.id !== facts.id && e.type !== "arrow" && e.type !== "line" && docOwner(e, elements) === e)
        .slice(0, 60)
        .map((e) => elementFacts(e, elements).title)
        .filter((t) => !t.startsWith("Untitled "));
      const transport = createGeminiTransport({ apiKey: s.apiKey, model: EXPLAIN_MODEL, stallMs: EXPLAIN_STALL_MS });
      const answer = await explainElement(facts, { title: boardTitle, mode, otherTitles }, useProfile.getState().profile, transport, (soFar) => {
        if (mounted.current) setPreview(soFar);
      });
      onPatch(facts.id, (current): ElementDocPatch => {
        const points: DocBlock[] = answer.points.map((p) => newBlock("bullet", p));
        return {
          ...(readWhy(current) ? {} : { why: answer.why }),
          ...(hasContent(readBlocks(current)) || points.length === 0 ? {} : { blocks: points }),
        };
      });
    } catch (err) {
      if (classifyGenerationError(err) === "invalid_key") s.setKeyRejected(true);
      notify.error(describeGenerationError(err), { id: "doc-ai-error" });
    } finally {
      if (mounted.current) {
        setWriting(false);
        setPreview("");
      }
    }
  };
  return { writing, preview, write: () => void write() };
}
