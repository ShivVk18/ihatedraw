"use client";

/**
 * Pip's stage: a layer over the canvas (pointer events only on Pip itself).
 * Pip hops out of the AI bar while the model thinks, flies to each card as it
 * is drawn (pencil tip on the card's top-left corner), follows the camera,
 * waves when done and flies back into the bar.
 *
 * Performance: only transform and opacity animate. One requestAnimationFrame
 * loop reads the camera and feeds two springs; the trail dots are moved by
 * writing their transforms directly, never through React state.
 */
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AnimatePresence, motion, useMotionValue, useSpring } from "motion/react";
import { Pip, PIP_PENCIL_TIP, type PipExpression } from "@sketchdoc/canvas-kit/mascot/Pip";
import { useCanvasHandle } from "@sketchdoc/canvas-kit/handle-provider";
import { useLabels } from "@sketchdoc/ui/labels";
import { useComposer, type PipPhase } from "./store";
import { thinkingLines, usePipMode } from "./pip-mode";

const SIZE = 56;
const SLOT_SIZE = 32;
const TRAIL = 6;
/** Phases in which Pip is out of the bar, on the canvas. */
const ON_STAGE: readonly PipPhase[] = ["thinking", "drawing", "paused", "done", "error", "returning"];

interface Anchor {
  /** Top-left of Pip's box while it floats above the bar. */
  left: number;
  top: number;
  /** Offset from the anchor to Pip's slot inside the bar. */
  slotDx: number;
  slotDy: number;
}

/** Bar and slot positions relative to the layer; read on phase change and resize only. */
function measureAnchor(layer: HTMLElement): Anchor | null {
  const root = layer.parentElement;
  const slot = root?.querySelector<HTMLElement>("[data-pip-slot]");
  const bar = root?.querySelector<HTMLElement>("[data-ai-bar]");
  if (!slot || !bar) return null;
  const l = layer.getBoundingClientRect();
  const s = slot.getBoundingClientRect();
  const b = bar.getBoundingClientRect();
  const cx = s.left + s.width / 2 - l.left;
  const cy = s.top + s.height / 2 - l.top;
  const left = Math.max(8, cx - SIZE / 2);
  // Pip's centre floats 64 px above the bar.
  const top = b.top - l.top - 64 - SIZE / 2;
  return { left, top, slotDx: cx - SIZE / 2 - left, slotDy: cy - SIZE / 2 - top };
}

export function PipLayer() {
  const mode = usePipMode();
  const phase = useComposer((s) => s.phase);
  const layerRef = useRef<HTMLDivElement>(null);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const onStage = mode === "full" && ON_STAGE.includes(phase);

  useLayoutEffect(() => {
    if (!onStage) return;
    const layer = layerRef.current;
    if (!layer) return;
    const update = () => setAnchor(measureAnchor(layer));
    update();
    window.addEventListener("resize", update);
    return () => window.removeEventListener("resize", update);
  }, [onStage]);

  return (
    <div ref={layerRef} data-testid="pip-layer" className="pointer-events-none absolute inset-0 z-[25] overflow-hidden">
      <AnimatePresence>{onStage && anchor && <StagePip key="pip" anchor={anchor} />}</AnimatePresence>
    </div>
  );
}

function StagePip({ anchor }: { anchor: Anchor }) {
  const handle = useCanvasHandle();
  const labels = useLabels();
  const phase = useComposer((s) => s.phase);
  const cardSeq = useComposer((s) => s.cardSeq);
  const controls = useComposer((s) => s.controls);

  // Spring-followed offset from the anchor. x and y use different springs so
  // flights curve instead of travelling in a straight line.
  const tx = useMotionValue(anchor.slotDx);
  const ty = useMotionValue(anchor.slotDy);
  const x = useSpring(tx, { stiffness: 120, damping: 16 });
  const y = useSpring(ty, { stiffness: 95, damping: 15 });
  const scaleTarget = useMotionValue(SLOT_SIZE / SIZE);
  const scale = useSpring(scaleTarget, { stiffness: 260, damping: 20 });
  const [facing, setFacing] = useState<1 | -1>(1);
  const trailRefs = useRef<(HTMLSpanElement | null)[]>([]);

  // Hop out of the bar on mount.
  useEffect(() => {
    tx.set(0);
    ty.set(0);
    scaleTarget.set(1);
  }, [tx, ty, scaleTarget]);

  // One rAF loop: follow the current card through camera moves, and draw the trail.
  useEffect(() => {
    let raf = 0;
    let lastTargetX = Number.NaN;
    const history: { x: number; y: number }[] = [];
    let lastSample = 0;
    const tick = (now: number) => {
      const s = useComposer.getState();
      const c = s.card;
      const following = c && (s.phase === "drawing" || s.phase === "paused" || s.phase === "done");
      if (s.phase === "returning") {
        tx.set(anchor.slotDx);
        ty.set(anchor.slotDy);
        scaleTarget.set(SLOT_SIZE / SIZE);
      } else if (following && handle) {
        const v = handle.getViewport();
        // Scene → layer coordinates (the layer shares the canvas's origin).
        const cornerX = (c.rect.x + v.scrollX) * v.zoom;
        const cornerY = (c.rect.y + v.scrollY) * v.zoom;
        const k = SIZE / 64;
        const tipX = (PIP_PENCIL_TIP.x) * k;
        const tipY = PIP_PENCIL_TIP.y * k;
        // Pencil tip on the card's top-left corner; Pip's body sits up-left of it.
        const nextX = cornerX - tipX - anchor.left;
        const nextY = cornerY - tipY - anchor.top;
        if (Math.abs(nextX - tx.get()) > 0.5 || Math.abs(nextY - ty.get()) > 0.5) {
          if (!Number.isNaN(lastTargetX) && Math.abs(nextX - lastTargetX) > 12) setFacing(nextX < lastTargetX ? -1 : 1);
          lastTargetX = nextX;
          tx.set(nextX);
          ty.set(nextY);
        }
      } else if (s.phase === "thinking") {
        tx.set(0);
        ty.set(0);
      }

      // Trail: recent positions while Pip is moving fast enough to leave one.
      const cx = x.get();
      const cy = y.get();
      const speed = Math.hypot(x.getVelocity(), y.getVelocity());
      if (now - lastSample > 45) {
        lastSample = now;
        history.unshift({ x: cx, y: cy });
        history.length = Math.min(history.length, TRAIL);
      }
      const visible = speed > 120 && s.phase !== "returning";
      trailRefs.current.forEach((dot, i) => {
        const p = history[i + 1];
        if (!dot) return;
        if (!p || !visible) {
          dot.style.opacity = "0";
          return;
        }
        dot.style.transform = `translate3d(${p.x + SIZE * 0.88}px, ${p.y + SIZE * 0.86}px, 0)`;
        dot.style.opacity = String(0.55 * (1 - i / TRAIL));
      });
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [anchor, handle, scaleTarget, tx, ty, x, y]);

  // Hatch flash where each card appears.
  const [flash, setFlash] = useState<{ seq: number; left: number; top: number; w: number; h: number } | null>(null);
  useEffect(
    () =>
      useComposer.subscribe((st, prev) => {
        const c = st.card;
        if (st.cardSeq === prev.cardSeq || !c || !handle) return;
        const v = handle.getViewport();
        setFlash({
          seq: st.cardSeq,
          left: (c.rect.x + v.scrollX) * v.zoom,
          top: (c.rect.y + v.scrollY) * v.zoom,
          w: c.rect.width * v.zoom,
          h: c.rect.height * v.zoom,
        });
      }),
    [handle],
  );

  // Error face: × eyes and a head shake; the store moves to "returning" after 1 s.
  const shake = phase === "error" ? 1 : 0;

  // Long-press (or Shift+click) skips to the end; click pauses / resumes.
  const pressTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressed = useRef(false);
  const clearPress = () => {
    if (pressTimer.current) clearTimeout(pressTimer.current);
    pressTimer.current = null;
  };
  const interactive = phase === "drawing" || phase === "paused";
  const onClick = (e: React.MouseEvent) => {
    if (longPressed.current) {
      longPressed.current = false;
      return;
    }
    if (!interactive) return;
    if (e.shiftKey) controls?.skip();
    else if (phase === "paused") controls?.resume();
    else controls?.pause();
  };

  const expression: PipExpression =
    phase === "paused" ? "closed" : phase === "done" ? "happy" : phase === "error" ? "cross" : phase === "thinking" ? "look" : "neutral";
  const label =
    phase === "drawing"
      ? "Pause drawing"
      : phase === "paused"
        ? "Resume drawing"
        : phase === "thinking"
          ? "Pip is thinking"
          : phase === "done"
            ? "Pip finished drawing"
            : phase === "error"
              ? "Pip hit a problem"
              : "Pip";

  return (
    <>
      {flash && <HatchFlash key={flash.seq} {...flash} />}
      {Array.from({ length: TRAIL }, (_, i) => (
        <span
          key={i}
          ref={(el) => {
            trailRefs.current[i] = el;
          }}
          aria-hidden
          className="absolute top-0 left-0 size-[5px] rounded-full bg-agent opacity-0 ring-1 ring-[#16181D]/30 will-change-transform"
          style={{ marginLeft: anchor.left, marginTop: anchor.top }}
        />
      ))}
      <motion.div
        className="absolute top-0 left-0 will-change-transform"
        style={{ left: anchor.left, top: anchor.top, x, y, scale, originX: 0.5, originY: 0.5 }}
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0, transition: { duration: 0.12 } }}
        transition={{ duration: 0.12 }}
      >
        <motion.div
          animate={phase === "thinking" ? { y: [0, -4, 0] } : { y: 0 }}
          transition={phase === "thinking" ? { duration: 1.6, repeat: Infinity, ease: "easeInOut" } : { duration: 0.2 }}
        >
          <button
            type="button"
            data-testid="pip"
            data-pip-phase={phase}
            aria-label={label}
            title={phase === "paused" ? "Click to continue" : interactive ? "Click to pause · Shift+click to skip" : undefined}
            onClick={onClick}
            onPointerDown={() => {
              if (!interactive) return;
              longPressed.current = false;
              clearPress();
              pressTimer.current = setTimeout(() => {
                longPressed.current = true;
                controls?.skip();
              }, 550);
            }}
            onPointerUp={clearPress}
            onPointerLeave={clearPress}
            className="pointer-events-auto block rounded-full outline-none focus-visible:ring-2 focus-visible:ring-accent"
          >
            <Pip
              size={SIZE}
              expression={expression}
              facing={facing}
              wiggle={phase === "drawing" ? cardSeq : 0}
              antennaBlink={phase === "thinking" ? 1 : 0}
              shake={shake}
              waving={phase === "done"}
            />
          </button>
          {phase === "done" && <Sparkles />}
        </motion.div>
        <AnimatePresence>
          {(phase === "thinking" || phase === "paused") && (
            <motion.div
              key={phase}
              initial={{ opacity: 0, x: -4 }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.18 }}
              className="absolute top-3 left-[60px] rounded-full bg-[#16181D] px-2.5 py-1 font-mono text-[11px] whitespace-nowrap text-white shadow-lift"
            >
              {phase === "thinking" ? <ThinkingLabel lines={thinkingLines(labels.mode)} /> : "Click to continue"}
            </motion.div>
          )}
        </AnimatePresence>
      </motion.div>
    </>
  );
}

/** "thinking…" with three lime dots; after 4 s, friendly lines take turns. */
function ThinkingLabel({ lines }: { lines: string[] }) {
  const [i, setI] = useState(-1);
  useEffect(() => {
    let interval: ReturnType<typeof setInterval> | undefined;
    const start = setTimeout(() => {
      setI(0);
      interval = setInterval(() => setI((n) => (n + 1) % lines.length), 2200);
    }, 4000);
    return () => {
      clearTimeout(start);
      if (interval) clearInterval(interval);
    };
  }, [lines.length]);
  return (
    <span className="inline-flex items-center gap-1.5">
      <span>{i < 0 ? "thinking…" : lines[i]}</span>
      <span aria-hidden className="inline-flex gap-[3px]">
        {[0, 1, 2].map((d) => (
          <motion.span
            key={d}
            className="size-[4px] rounded-full bg-agent"
            animate={{ opacity: [0.25, 1, 0.25] }}
            transition={{ duration: 1, repeat: Infinity, delay: d * 0.18 }}
          />
        ))}
      </span>
    </span>
  );
}

function Sparkles() {
  return (
    <span aria-hidden className="pointer-events-none absolute top-1/2 left-1/2">
      {Array.from({ length: 6 }, (_, i) => {
        const a = (i / 6) * Math.PI * 2 - Math.PI / 2;
        return (
          <motion.span
            key={i}
            className="absolute -mt-[3px] -ml-[3px] size-[6px] rotate-45 rounded-[1px] bg-agent"
            initial={{ x: 0, y: 0, opacity: 1, scale: 0.4 }}
            animate={{ x: Math.cos(a) * 38, y: Math.sin(a) * 38, opacity: 0, scale: 1 }}
            transition={{ duration: 0.6, ease: "easeOut" }}
          />
        );
      })}
    </span>
  );
}

/** Faint blue hatch over a card as it appears: scales in from 0.96 and fades. */
function HatchFlash({ left, top, w, h }: { left: number; top: number; w: number; h: number }) {
  return (
    <motion.span
      aria-hidden
      className="absolute rounded-[10px]"
      style={{
        left,
        top,
        width: w,
        height: h,
        backgroundImage: "repeating-linear-gradient(135deg, rgba(47,91,255,.22) 0 2px, transparent 2px 7px)",
      }}
      initial={{ opacity: 0, scale: 0.96 }}
      animate={{ opacity: [0, 0.9, 0], scale: 1 }}
      transition={{ duration: 0.42, ease: "easeOut" }}
    />
  );
}
