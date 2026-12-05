/**
 * Debounced, strictly-serialised autosave queue.
 *
 * Guarantees:
 *  - At most one save request is in flight per drawing.
 *  - Changes made while a save is in flight are coalesced into exactly one
 *    follow-up save containing the *latest* snapshot.
 *  - Each save carries the server version it is based on; the server rejects
 *    stale writes (409), which moves the queue into the `conflict` state
 *    instead of silently overwriting newer data.
 *
 * Framework-free so it can be unit-tested with fake timers.
 */

export type SaveStatus = "saved" | "dirty" | "saving" | "error" | "conflict";

export interface SaveResult {
  version: number;
}

export class SaveConflictError extends Error {
  constructor(public readonly serverVersion: number | null) {
    super("Version conflict");
    this.name = "SaveConflictError";
  }
}

export interface SaveQueueOptions<T> {
  initialVersion: number;
  debounceMs: number;
  /** Must throw `SaveConflictError` on a version conflict. */
  save: (snapshot: T, baseVersion: number, force: boolean) => Promise<SaveResult>;
  onStatusChange?: (status: SaveStatus, error?: unknown) => void;
  onSaved?: (version: number, snapshot: T) => void;
}

export class SaveQueue<T> {
  private version: number;
  private pending: T | null = null;
  private inFlight: Promise<void> | null = null;
  private timer: ReturnType<typeof setTimeout> | null = null;
  private _status: SaveStatus = "saved";
  private disposed = false;

  constructor(private readonly opts: SaveQueueOptions<T>) {
    this.version = opts.initialVersion;
  }

  get status(): SaveStatus {
    return this._status;
  }

  get currentVersion(): number {
    return this.version;
  }

  /** True if there are changes that are not yet persisted. */
  get hasUnsavedChanges(): boolean {
    return this.pending !== null || this.inFlight !== null || this._status === "conflict";
  }

  /** Records the latest snapshot and (re)starts the debounce timer. */
  schedule(snapshot: T): void {
    if (this.disposed) return;
    this.pending = snapshot;
    if (this._status === "conflict") return; // wait for the user to resolve
    this.setStatus(this.inFlight ? "saving" : "dirty");
    this.clearTimer();
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run(false);
    }, this.opts.debounceMs);
  }

  /** Saves immediately (e.g. Ctrl+S, tab hidden, leaving the page). */
  async flush(): Promise<void> {
    this.clearTimer();
    if (this._status === "conflict") return;
    await this.run(false);
  }

  /** Resolves a conflict by overwriting the server copy with the local scene. */
  async forceOverwrite(latest: T): Promise<void> {
    this.clearTimer();
    this.pending = latest;
    await this.run(true);
  }

  /** Retries after an error. */
  async retry(): Promise<void> {
    await this.flush();
  }

  dispose(): void {
    this.disposed = true;
    this.clearTimer();
  }

  private async run(force: boolean): Promise<void> {
    // Serialise: wait for the active request, then save whatever is latest.
    while (this.inFlight) await this.inFlight;
    if (this.pending === null) {
      if (this._status !== "error" && this._status !== "conflict") this.setStatus("saved");
      return;
    }
    if (this._status === "conflict" && !force) return;

    const snapshot = this.pending;
    this.pending = null;
    this.setStatus("saving");

    this.inFlight = (async () => {
      try {
        const result = await this.opts.save(snapshot, this.version, force);
        this.version = result.version;
        this.failures = 0;
        this.opts.onSaved?.(result.version, snapshot);
        this.setStatus(this.pending === null ? "saved" : "dirty");
      } catch (err) {
        // Keep the newest data: only restore the snapshot if nothing newer arrived.
        this.pending ??= snapshot;
        this.clearTimer();
        if (err instanceof SaveConflictError) {
          this.setStatus("conflict", err);
        } else {
          this.setStatus("error", err);
          this.scheduleRetry();
        }
      }
    })();

    try {
      await this.inFlight;
    } finally {
      this.inFlight = null;
    }

    // Changes arrived during the request and their debounce already elapsed.
    if (this.pending !== null && this._status === "dirty" && !this.timer) await this.run(false);
  }

  private failures = 0;

  /** Exponential backoff (1s, 2s, 4s … 30s) for transient failures. */
  private scheduleRetry(): void {
    if (this.disposed) return;
    const delay = Math.min(30_000, 1000 * 2 ** this.failures);
    this.failures += 1;
    this.timer = setTimeout(() => {
      this.timer = null;
      void this.run(false);
    }, delay);
  }

  private clearTimer(): void {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  private setStatus(status: SaveStatus, error?: unknown): void {
    if (this.disposed && status !== "saved") return;
    this._status = status;
    this.opts.onStatusChange?.(status, error);
  }
}
