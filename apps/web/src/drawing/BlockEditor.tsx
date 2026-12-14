"use client";

/**
 * Small block editor for element pages: one plain-text field per block, a "/"
 * menu, markdown shortcuts and list continuation. The editing rules are in
 * ./element-doc (pure); this file only handles keys, focus and looks.
 */
import { useEffect, useId, useLayoutEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { ArrowDown, ArrowUp, Check, Code, Heading, List, ListChecks, Minus, Quote, Trash2, Type } from "lucide-react";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@sketchdoc/ui/components/dropdown-menu";
import { cn } from "@sketchdoc/ui/lib/utils";
import {
  markdownToBlocks,
  matchShortcut,
  mergeBack,
  moveBlock,
  moveBlockTo,
  newBlock,
  setType,
  splitBlock,
  type DocBlock,
  type DocBlockType,
  type EditResult,
} from "./element-doc";

const COMMIT_MS = 400;
/** A press that moves less than this is a click (opens the block menu), not a drag. */
const DRAG_START_PX = 4;
const SCROLL_EDGE_PX = 48;
const SCROLL_STEP_PX = 8;

const scrollParent = (node: HTMLElement): HTMLElement | null => {
  for (let n = node.parentElement; n; n = n.parentElement) {
    if (/auto|scroll/.test(getComputedStyle(n).overflowY) && n.scrollHeight > n.clientHeight) return n;
  }
  return null;
};

const scrollIntoView = (node: HTMLElement | null) => node?.scrollIntoView({ block: "nearest" });

const BLOCK_MENU: readonly { type: DocBlockType; label: string; hint: string; icon: typeof Type }[] = [
  { type: "text", label: "Text", hint: "", icon: Type },
  { type: "heading", label: "Heading", hint: "#", icon: Heading },
  { type: "bullet", label: "Bullet list", hint: "-", icon: List },
  { type: "todo", label: "To-do", hint: "[]", icon: ListChecks },
  { type: "quote", label: "Quote", hint: ">", icon: Quote },
  { type: "code", label: "Code", hint: "```", icon: Code },
  { type: "divider", label: "Divider", hint: "---", icon: Minus },
];

/** A textarea that is exactly as tall as its text (an invisible copy sets the height). */
export function GrowingText({ className, value, ...props }: React.ComponentProps<"textarea"> & { value: string }) {
  return (
    <span className={cn("grid min-w-0 flex-1", className)}>
      <span aria-hidden className="invisible col-start-1 row-start-1 break-words whitespace-pre-wrap">
        {value || props.placeholder}
        {"​"}
      </span>
      <textarea
        rows={1}
        value={value}
        {...props}
        className="col-start-1 row-start-1 h-full w-full resize-none overflow-hidden bg-transparent break-words outline-none placeholder:text-ink-4"
      />
    </span>
  );
}

/**
 * Local draft of a stored value: shows edits at once, commits them after a
 * pause, on blur and on unmount, and follows outside changes otherwise.
 */
export function useDraft<T>(stored: T, commit: (value: T) => void) {
  const [draft, setDraft] = useState<{ value: T } | null>(null);
  const pending = useRef<{ value: T } | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const commitRef = useRef(commit);
  useEffect(() => {
    commitRef.current = commit;
  });
  const [flush] = useState(() => () => {
    clearTimeout(timer.current);
    const p = pending.current;
    pending.current = null;
    if (!p) return;
    commitRef.current(p.value);
    setDraft(null);
  });
  useEffect(() => flush, [flush]);
  const change = (value: T) => {
    pending.current = { value };
    setDraft({ value });
    clearTimeout(timer.current);
    timer.current = setTimeout(flush, COMMIT_MS);
  };
  return { value: draft ? draft.value : stored, change, flush };
}

/**
 * Drag a block by its left margin. The row follows the pointer; `to` is where
 * it would land, counted among the other blocks.
 */
function useBlockDrag(onDrop: (id: string, to: number) => void) {
  const [drag, setDrag] = useState<{ id: string; to: number } | null>(null);
  const stop = useRef<(() => void) | null>(null);
  const justDragged = useRef(false);
  const dropRef = useRef(onDrop);
  useEffect(() => {
    dropRef.current = onDrop;
  });
  useEffect(() => () => stop.current?.(), []);

  const start = (e: PointerEvent<HTMLElement>, id: string) => {
    // Also keeps the menu from opening on press: it opens on click instead.
    e.preventDefault();
    justDragged.current = false;
    if (e.button !== 0 || !e.isPrimary || stop.current) return;
    const handle = e.currentTarget;
    const row = handle.closest<HTMLElement>("[data-block]")!;
    const root = row.parentElement!;
    const pointerId = e.pointerId;
    const startY = e.clientY;
    let y = startY;
    let to = -1;
    let frame = 0;
    let scroller: HTMLElement | null = null;
    let grabbedAt = 0;

    const place = () => {
      const rootTop = root.getBoundingClientRect().top;
      const top = Math.max(0, Math.min(root.offsetHeight - row.offsetHeight, y - rootTop - grabbedAt));
      row.style.transform = `translateY(${top - row.offsetTop}px)`;
      const others = [...root.querySelectorAll<HTMLElement>(":scope > [data-block]")].filter((n) => n !== row);
      const next = others.filter((n) => {
        const r = n.getBoundingClientRect();
        return r.top + r.height / 2 < y;
      }).length;
      if (next !== to) setDrag({ id, to: (to = next) });
    };
    const tick = () => {
      if (scroller) {
        const r = scroller.getBoundingClientRect();
        const by = y < r.top + SCROLL_EDGE_PX ? -SCROLL_STEP_PX : y > r.bottom - SCROLL_EDGE_PX ? SCROLL_STEP_PX : 0;
        if (by) {
          scroller.scrollTop += by;
          place();
        }
      }
      frame = requestAnimationFrame(tick);
    };
    const move = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      y = ev.clientY;
      if (to < 0) {
        if (Math.abs(y - startY) < DRAG_START_PX) return;
        justDragged.current = true;
        grabbedAt = startY - row.getBoundingClientRect().top;
        scroller = scrollParent(root);
        frame = requestAnimationFrame(tick);
      }
      place();
    };
    const end = () => {
      stop.current = null;
      cancelAnimationFrame(frame);
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", cancel);
      window.removeEventListener("keydown", key, true);
      row.style.transform = "";
      setDrag(null);
    };
    const up = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId !== pointerId) return;
      const target = to;
      end();
      if (target >= 0) dropRef.current(id, target);
    };
    const cancel = (ev: globalThis.PointerEvent) => {
      if (ev.pointerId === pointerId) end();
    };
    const key = (ev: globalThis.KeyboardEvent) => {
      if (ev.key !== "Escape" || to < 0) return;
      ev.preventDefault();
      ev.stopPropagation();
      end();
    };
    stop.current = end;
    handle.setPointerCapture(pointerId);
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", cancel);
    window.addEventListener("keydown", key, true);
  };

  return { drag, start, wasDrag: () => justDragged.current };
}

export function BlockEditor({
  blocks: stored,
  readOnly,
  onCommit,
}: {
  blocks: readonly DocBlock[];
  readOnly: boolean;
  onCommit: (blocks: readonly DocBlock[]) => void;
}) {
  const { value, change, flush } = useDraft(stored, onCommit);
  // An empty page still has one line to type on; it is stored once it has text.
  const [blank] = useState(() => newBlock());
  const blocks = value.length > 0 || readOnly ? value : [blank];

  const listId = useId();
  const rootRef = useRef<HTMLDivElement>(null);
  const focusNext = useRef<EditResult["focus"] | null>(null);
  const blockMenuOpen = useRef(false);
  const [menu, setMenu] = useState<{ id: string; index: number } | null>(null);

  const [optionsFor, setOptionsFor] = useState<string | null>(null);
  const [activeId, setActiveId] = useState<string | null>(null);
  const active = blocks.find((b) => b.id === activeId);

  const focusPending = () => {
    const f = focusNext.current;
    if (!f) return;
    const field = rootRef.current?.querySelector<HTMLTextAreaElement>(`[data-block="${CSS.escape(f.id)}"] textarea`);
    if (!field) return;
    focusNext.current = null;
    field.focus();
    field.setSelectionRange(f.caret, f.caret);
  };
  useLayoutEffect(() => {
    // An open block menu holds the focus; it hands over when it closes.
    if (!blockMenuOpen.current) focusPending();
  });

  const apply = (r: EditResult | null) => {
    if (!r) return;
    focusNext.current = r.focus;
    setMenu(null);
    change(r.blocks);
  };

  const query = menu ? (blocks.find((b) => b.id === menu.id)?.text ?? "") : "";
  const options = query.startsWith("/")
    ? BLOCK_MENU.filter((o) => o.label.toLowerCase().includes(query.slice(1).trim().toLowerCase()))
    : [];
  const menuOpen = menu !== null && options.length > 0;
  const picked = menuOpen ? Math.min(menu.index, options.length - 1) : 0;

  const onText = (block: DocBlock, text: string) => {
    if (block.type === "text") {
      const m = matchShortcut(text);
      if (m) {
        const r = setType(blocks, block.id, m.type, m.rest);
        return apply({ ...r, focus: { ...r.focus, caret: 0 } });
      }
    }
    const opening = block.type !== "code" && text.startsWith("/");
    setMenu(opening ? (menu?.id === block.id ? { ...menu, index: 0 } : block.text ? null : { id: block.id, index: 0 }) : null);
    change(blocks.map((b) => (b.id === block.id ? { ...b, text } : b)));
  };

  const focusSibling = (id: string, by: -1 | 1): boolean => {
    let i = blocks.findIndex((b) => b.id === id) + by;
    while (blocks[i]?.type === "divider") i += by;
    const next = blocks[i];
    if (!next) return false;
    const field = rootRef.current?.querySelector<HTMLTextAreaElement>(`[data-block="${CSS.escape(next.id)}"] textarea`);
    const caret = by < 0 ? next.text.length : 0;
    field?.focus();
    field?.setSelectionRange(caret, caret);
    return true;
  };

  const onKeyDown = (e: KeyboardEvent<HTMLTextAreaElement>, block: DocBlock) => {
    // Enter while composing (Hindi, Japanese… keyboards) belongs to the keyboard.
    if (e.nativeEvent.isComposing) return;
    const { selectionStart: start, selectionEnd: end } = e.currentTarget;

    if (menuOpen && menu.id === block.id) {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const step = e.key === "ArrowDown" ? 1 : -1;
        return setMenu({ id: block.id, index: (picked + step + options.length) % options.length });
      }
      if (e.key === "Enter" || e.key === "Tab") {
        e.preventDefault();
        return apply(setType(blocks, block.id, options[picked]!.type, ""));
      }
      if (e.key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        return setMenu(null);
      }
    }
    if (e.altKey && (e.key === "ArrowUp" || e.key === "ArrowDown")) {
      e.preventDefault();
      return apply({ blocks: moveBlock(blocks, block.id, e.key === "ArrowUp" ? -1 : 1), focus: { id: block.id, caret: start } });
    }
    if (e.key === "Enter" && !e.shiftKey) {
      // Code keeps its line breaks; ⌘/Ctrl+Enter leaves the code block.
      if (block.type === "code") {
        if (!e.metaKey && !e.ctrlKey) return;
        e.preventDefault();
        return apply(splitBlock(blocks, block.id, block.text.length));
      }
      e.preventDefault();
      return apply(splitBlock(blocks, block.id, start, end));
    }
    if (e.key === "Backspace" && start === 0 && end === 0) {
      const r = mergeBack(blocks, block.id);
      if (r) e.preventDefault();
      return apply(r);
    }
    if (e.key === "ArrowUp" && !e.shiftKey && start === 0 && end === 0 && focusSibling(block.id, -1)) e.preventDefault();
    if (e.key === "ArrowDown" && !e.shiftKey && start === block.text.length && focusSibling(block.id, 1)) e.preventDefault();
  };

  const onPaste = (e: React.ClipboardEvent<HTMLTextAreaElement>, block: DocBlock) => {
    const text = e.clipboardData.getData("text/plain");
    if (block.type === "code" || !text.trim().includes("\n")) return;
    const pasted = markdownToBlocks(text);
    if (pasted.length === 0) return;
    e.preventDefault();
    const { selectionStart: start, selectionEnd: end } = e.currentTarget;
    const i = blocks.findIndex((b) => b.id === block.id);
    const before = { ...block, text: block.text.slice(0, start) };
    const after = newBlock("text", block.text.slice(end));
    const last = pasted.at(-1)!;
    apply({
      blocks: [
        ...blocks.slice(0, i),
        ...(before.text ? [before] : []),
        ...pasted,
        ...(after.text || last.type === "divider" ? [after] : []),
        ...blocks.slice(i + 1),
      ],
      focus: last.type === "divider" ? { id: after.id, caret: 0 } : { id: last.id, caret: last.text.length },
    });
  };

  const remove = (id: string) => {
    setMenu(null);
    change(blocks.filter((b) => b.id !== id));
  };

  /** The type bar: changes the block being written, or adds one at the end. */
  const chooseType = (type: DocBlockType) => {
    const last = blocks.at(-1);
    const target = active ?? (last && last.type !== "divider" && !last.text ? last : undefined);
    if (type === "divider" ? target && !target.text : target) {
      return apply(setType(blocks, target!.id, target!.type === type ? "text" : type));
    }
    // A divider never replaces text: it goes below it, with a line to carry on writing.
    const added = type === "divider" ? [newBlock("divider"), newBlock()] : [newBlock(type)];
    const i = target ? blocks.indexOf(target) + 1 : blocks.length;
    apply({ blocks: [...blocks.slice(0, i), ...added, ...blocks.slice(i)], focus: { id: added.at(-1)!.id, caret: 0 } });
  };

  /** A click on the empty page below the blocks carries on writing there. */
  const writeBelow = () => {
    const last = blocks.at(-1);
    if (last && last.type !== "divider" && !last.text) {
      focusNext.current = { id: last.id, caret: 0 };
      return focusPending();
    }
    const added = newBlock();
    apply({ blocks: [...blocks, added], focus: { id: added.id, caret: 0 } });
  };

  const { drag, start: startDrag, wasDrag } = useBlockDrag((id, to) => {
    const moved = moveBlockTo(blocks, id, to);
    if (moved === blocks) return;
    setMenu(null);
    change(moved);
  });
  // The line that shows where the dragged block lands; none where it already is.
  const others = drag ? blocks.filter((b) => b.id !== drag.id) : [];
  const moves = drag !== null && blocks.findIndex((b) => b.id === drag.id) !== drag.to;
  const lineBefore = moves ? others[drag.to]?.id : undefined;
  const lineAfter = moves && drag.to >= others.length ? others.at(-1)?.id : undefined;

  return (
    <div
      ref={rootRef}
      data-testid="block-editor"
      onBlur={(e) => {
        // React also reports focus moving inside the block menu, which is elsewhere in the page.
        if (!e.currentTarget.contains(e.target) || e.currentTarget.contains(e.relatedTarget)) return;
        setMenu(null);
        setActiveId(null);
        flush();
      }}
    >
      {!readOnly && (
        <div role="toolbar" aria-label="Block type" className="sticky top-0 z-10 -mx-1.5 mb-2 flex gap-0.5 bg-panel py-1">
          {BLOCK_MENU.map((o) => (
            <button
              key={o.type}
              type="button"
              aria-label={o.label}
              aria-pressed={active?.type === o.type}
              title={o.hint ? `${o.label} (${o.hint})` : o.label}
              // Keeps the cursor in the block being written.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => chooseType(o.type)}
              className={cn(
                "grid size-8 place-items-center rounded-[10px] text-ink-3 transition-colors hover:bg-muted hover:text-ink",
                active?.type === o.type && "bg-muted text-ink",
              )}
            >
              <o.icon className="size-4" strokeWidth={1.75} />
            </button>
          ))}
        </div>
      )}
      <div className="relative">
      {blocks.map((b, i) => (
        <div key={b.id} data-block={b.id} data-type={b.type} className={cn(
            "relative flex items-start gap-1 rounded-[8px]",
            drag?.id === b.id ? "z-10 bg-panel shadow-lift" : !drag && "has-[>[data-grip]:hover]:bg-muted/60",
          )}
        >
          {(lineBefore === b.id || lineAfter === b.id) && (
            <span
              aria-hidden
              data-testid="drop-line"
              className={cn("pointer-events-none absolute inset-x-0 z-10 h-0.5 rounded-full bg-accent", lineBefore === b.id ? "-top-px" : "-bottom-px")}
            />
          )}
          {!readOnly && (
            <DropdownMenu
              open={optionsFor === b.id}
              onOpenChange={(open) => {
                if (open) blockMenuOpen.current = true;
                setOptionsFor(open ? b.id : null);
              }}
            >
              <DropdownMenuTrigger asChild>
                <button
                  type="button"
                  aria-label="Block options"
                  title="Drag to move, click for options"
                  data-grip
                  onPointerDown={(e) => startDrag(e, b.id)}
                  onClick={() => {
                    if (wasDrag()) return;
                    blockMenuOpen.current = true;
                    setOptionsFor(b.id);
                  }}
                  // No icon: the margin itself is the handle, plus the bullet or the divider line.
                  className={cn(
                    "absolute inset-y-0 -left-6 cursor-grab touch-none rounded-[8px] active:cursor-grabbing",
                    b.type === "divider" ? "right-0" : b.type === "bullet" ? "w-10" : "w-6",
                  )}
                />
              </DropdownMenuTrigger>
              <DropdownMenuContent
                align="start"
                className="w-48"
                onCloseAutoFocus={(e) => {
                  blockMenuOpen.current = false;
                  // Back to writing, not to the menu button.
                  focusNext.current ??= { id: b.id, caret: b.text.length };
                  e.preventDefault();
                  focusPending();
                  focusNext.current = null;
                }}
              >
                <DropdownMenuLabel className="font-mono text-[11px] font-medium text-muted-foreground">Turn into</DropdownMenuLabel>
                {BLOCK_MENU.filter((o) => o.type !== "divider" && o.type !== b.type).map((o) => (
                  <DropdownMenuItem key={o.type} onSelect={() => apply(setType(blocks, b.id, o.type))}>
                    <o.icon /> {o.label}
                  </DropdownMenuItem>
                ))}
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={i === 0} onSelect={() => change(moveBlock(blocks, b.id, -1))}>
                  <ArrowUp /> Move up
                </DropdownMenuItem>
                <DropdownMenuItem disabled={i === blocks.length - 1} onSelect={() => change(moveBlock(blocks, b.id, 1))}>
                  <ArrowDown /> Move down
                </DropdownMenuItem>
                <DropdownMenuItem variant="destructive" onSelect={() => remove(b.id)}>
                  <Trash2 /> Delete
                </DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          )}
          <BlockRow
            block={b}
            readOnly={readOnly}
            onToggle={() => change(blocks.map((x) => (x.id === b.id ? { ...x, checked: !x.checked } : x)))}
          >
            <GrowingText
              value={b.text}
              readOnly={readOnly}
              aria-label={`${BLOCK_MENU.find((o) => o.type === b.type)!.label} block`}
              aria-autocomplete="list"
              aria-controls={menuOpen && menu.id === b.id ? listId : undefined}
              aria-activedescendant={menuOpen && menu.id === b.id ? `${listId}-${options[picked]!.type}` : undefined}
              placeholder={b.type === "heading" ? "Heading" : b.type === "text" && blocks.length === 1 ? "Write more, or type / for blocks" : b.id === activeId && b.type !== "code" ? "Type / for blocks" : undefined}
              onFocus={() => setActiveId(b.id)}
              onChange={(e) => onText(b, e.target.value)}
              onKeyDown={readOnly ? undefined : (e) => onKeyDown(e, b)}
              onPaste={readOnly ? undefined : (e) => onPaste(e, b)}
              spellCheck={b.type !== "code"}
            />
          </BlockRow>

          {menuOpen && menu.id === b.id && (
            <ul
              id={listId}
              // Near the bottom of the panel the menu would open out of view.
              ref={scrollIntoView}
              role="listbox"
              aria-label="Block types"
              className="absolute top-full left-0 z-20 mt-1 w-56 rounded-[14px] border border-border bg-panel p-1 shadow-lift"
            >
              {options.map((o, j) => (
                <li
                  key={o.type}
                  id={`${listId}-${o.type}`}
                  role="option"
                  aria-selected={j === picked}
                  // Keeps focus in the text field.
                  onMouseDown={(e) => e.preventDefault()}
                  onMouseEnter={() => setMenu({ id: b.id, index: j })}
                  onClick={() => apply(setType(blocks, b.id, o.type, ""))}
                  className={cn("flex h-8 cursor-pointer items-center gap-2.5 rounded-[10px] px-2.5 text-[13px] text-ink", j === picked && "bg-muted")}
                >
                  <o.icon className="size-4 text-ink-3" strokeWidth={1.75} />
                  <span className="flex-1">{o.label}</span>
                  <span className="font-mono text-[11px] text-ink-4">{o.hint}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
      </div>
      {!readOnly && <div aria-hidden data-testid="write-below" onMouseDown={(e) => e.preventDefault()} onClick={writeBelow} className="min-h-40 cursor-text" />}
    </div>
  );
}

function BlockRow({ block, readOnly, onToggle, children }: { block: DocBlock; readOnly: boolean; onToggle: () => void; children: ReactNode }) {
  switch (block.type) {
    case "divider":
      return <hr className="my-3.5 flex-1 border-border-strong" />;
    case "heading":
      return <div className="flex flex-1 pt-4 pb-1 text-[17px] leading-snug font-semibold tracking-[-0.01em] text-ink">{children}</div>;
    case "quote":
      return <div className="my-1 flex flex-1 border-l-2 border-accent py-0.5 pl-3 text-[14.5px] leading-relaxed text-ink-2">{children}</div>;
    case "code":
      return <div className="my-1.5 flex flex-1 rounded-[12px] bg-muted px-3.5 py-2.5 font-mono text-[12.5px] leading-relaxed text-ink">{children}</div>;
    case "bullet":
      return (
        <div className="flex flex-1 gap-2.5 py-[3px] text-[14.5px] leading-relaxed text-ink-2">
          <span aria-hidden className="mt-[9px] ml-1 size-[5px] shrink-0 rounded-full bg-ink-3" />
          {children}
        </div>
      );
    case "todo":
      return (
        <div className={cn("flex flex-1 gap-2.5 py-[3px] text-[14.5px] leading-relaxed", block.checked ? "text-ink-4 [&_textarea]:line-through" : "text-ink-2")}>
          <button
            type="button"
            role="checkbox"
            aria-checked={Boolean(block.checked)}
            aria-label={block.text || "To-do"}
            disabled={readOnly}
            onClick={onToggle}
            className={cn(
              "mt-[4px] grid size-4 shrink-0 place-items-center rounded-[5px] border transition-colors",
              block.checked ? "border-accent bg-accent text-white" : "border-ink-4 hover:border-accent",
            )}
          >
            {block.checked && <Check className="size-3" strokeWidth={3} />}
          </button>
          {children}
        </div>
      );
    default:
      return <div className="flex flex-1 py-[3px] text-[14.5px] leading-relaxed text-ink-2">{children}</div>;
  }
}
