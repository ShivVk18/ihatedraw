/**
 * Coalesces a burst of writes into one: the latest value is written once the
 * burst pauses for `waitMs`. During a burst that never pauses it still writes
 * every `maxWaitMs`, so a crash loses at most that much.
 *
 * Framework-free so it can be unit-tested with fake timers.
 */
export interface TrailingWriterOptions<T> {
  waitMs: number;
  maxWaitMs: number;
  write: (value: T) => void;
}

export class TrailingWriter<T> {
  private pending: { value: T } | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  /** When the oldest unwritten value arrived. */
  private since = 0;

  constructor(private readonly opts: TrailingWriterOptions<T>) {}

  schedule(value: T): void {
    const now = Date.now();
    if (!this.pending) this.since = now;
    this.pending = { value };
    if (this.timer) clearTimeout(this.timer);
    const untilMax = Math.max(0, this.since + this.opts.maxWaitMs - now);
    this.timer = setTimeout(() => this.flush(), Math.min(this.opts.waitMs, untilMax));
  }

  /** Writes the latest value now, if one is waiting. */
  flush(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
    const { pending } = this;
    this.pending = null;
    if (pending) this.opts.write(pending.value);
  }
}
