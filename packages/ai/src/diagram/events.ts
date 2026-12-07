/**
 * Typed generation events. The engine emits them while a run moves from the
 * model call to the last card; UI (the composer bar and its mascot) listens.
 * Replay emits the same sequence again, so listeners need no special case.
 */

export interface SceneRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface CardProgress {
  /** 1-based position of the card in draw order. */
  index: number;
  total: number;
}

export interface GenerationStats {
  /** ms from start to the first card on the canvas; null when none was drawn. */
  firstCardMs: number | null;
  totalMs: number;
  cards: number;
}

export interface GenerationEvents {
  onStart(info: { replay: boolean }): void;
  /** The model answered; `cards` is how many cards will be drawn (0 if unknown). */
  onModelResponse(info: { cards: number }): void;
  onCardStart(cardId: string, sceneRect: SceneRect, progress: CardProgress): void;
  onCardDone(cardId: string, progress: CardProgress): void;
  onPause(): void;
  onResume(): void;
  onDone(stats: GenerationStats): void;
  onError(error: unknown): void;
}

export type GenerationListener = Partial<GenerationEvents>;

export interface GenerationEmitter {
  /** Adds a listener; returns a function that removes it. */
  on(listener: GenerationListener): () => void;
  /** Calls every listener's handler for the event, in the order they were added. */
  readonly emit: GenerationEvents;
}

const EVENT_NAMES = [
  "onStart",
  "onModelResponse",
  "onCardStart",
  "onCardDone",
  "onPause",
  "onResume",
  "onDone",
  "onError",
] as const satisfies readonly (keyof GenerationEvents)[];

export function createGenerationEmitter(): GenerationEmitter {
  const listeners = new Set<GenerationListener>();
  const emit = {} as GenerationEvents;
  for (const name of EVENT_NAMES) {
    (emit as unknown as Record<string, (...args: unknown[]) => void>)[name] = (...args: unknown[]) => {
      for (const l of [...listeners]) {
        const fn = l[name] as ((...a: unknown[]) => void) | undefined;
        fn?.(...args);
      }
    };
  }
  return {
    on(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    emit,
  };
}
