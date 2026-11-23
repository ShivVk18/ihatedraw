import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SaveConflictError, SaveQueue, type SaveStatus } from "@/drawing/save-queue";

interface Deferred<T> {
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
}
function deferred<T>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

/** Fake server with optimistic concurrency, plus manual control over responses. */
function setup(debounceMs = 500) {
  let serverVersion = 1;
  let serverData: string | null = null;
  let inFlight = 0;
  let maxInFlight = 0;
  const calls: { snapshot: string; baseVersion: number; force: boolean }[] = [];
  const gates: Deferred<void>[] = [];
  const statuses: SaveStatus[] = [];
  let manual = false;

  const queue = new SaveQueue<string>({
    initialVersion: 1,
    debounceMs,
    onStatusChange: (s) => statuses.push(s),
    save: async (snapshot, baseVersion, force) => {
      calls.push({ snapshot, baseVersion, force });
      inFlight += 1;
      maxInFlight = Math.max(maxInFlight, inFlight);
      try {
        if (manual) {
          const gate = deferred<void>();
          gates.push(gate);
          await gate.promise;
        }
        if (!force && baseVersion !== serverVersion) throw new SaveConflictError(serverVersion);
        serverVersion += 1;
        serverData = snapshot;
        return { version: serverVersion };
      } finally {
        inFlight -= 1;
      }
    },
  });

  return {
    queue,
    calls,
    statuses,
    gates,
    manualMode: () => {
      manual = true;
    },
    server: {
      get version() {
        return serverVersion;
      },
      get data() {
        return serverData;
      },
      bumpExternally: () => {
        serverVersion += 1;
        serverData = "external";
      },
    },
    get maxInFlight() {
      return maxInFlight;
    },
  };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("SaveQueue", () => {
  it("debounces rapid changes into a single save of the latest snapshot", async () => {
    const t = setup();
    t.queue.schedule("a");
    await vi.advanceTimersByTimeAsync(200);
    t.queue.schedule("b");
    await vi.advanceTimersByTimeAsync(200);
    t.queue.schedule("c");
    expect(t.queue.status).toBe("dirty");
    await vi.advanceTimersByTimeAsync(500);

    expect(t.calls.map((c) => c.snapshot)).toEqual(["c"]);
    expect(t.server.data).toBe("c");
    expect(t.queue.status).toBe("saved");
    expect(t.queue.hasUnsavedChanges).toBe(false);
  });

  it("never runs two saves at once and always ends with the newest data", async () => {
    const t = setup(100);
    t.manualMode();

    t.queue.schedule("v1");
    await vi.advanceTimersByTimeAsync(100); // v1 in flight
    expect(t.calls).toHaveLength(1);

    t.queue.schedule("v2");
    await vi.advanceTimersByTimeAsync(100);
    t.queue.schedule("v3");
    await vi.advanceTimersByTimeAsync(100); // debounce elapsed while v1 still in flight
    expect(t.calls).toHaveLength(1);

    t.gates[0].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.calls).toHaveLength(2);
    expect(t.calls[1]).toMatchObject({ snapshot: "v3", baseVersion: 2 });

    t.gates[1].resolve();
    await vi.advanceTimersByTimeAsync(0);
    expect(t.maxInFlight).toBe(1);
    expect(t.server.data).toBe("v3");
    expect(t.server.version).toBe(3);
    expect(t.queue.status).toBe("saved");
  });

  it("flush saves immediately without waiting for the debounce", async () => {
    const t = setup(10_000);
    t.queue.schedule("now");
    await t.queue.flush();
    expect(t.server.data).toBe("now");
    expect(t.queue.status).toBe("saved");
  });

  it("enters conflict instead of overwriting newer server data, and can force-overwrite", async () => {
    const t = setup(100);
    t.server.bumpExternally(); // another tab saved
    t.queue.schedule("mine");
    await vi.advanceTimersByTimeAsync(100);

    expect(t.queue.status).toBe("conflict");
    expect(t.server.data).toBe("external");
    expect(t.queue.hasUnsavedChanges).toBe(true);

    // Further edits do not trigger saves while in conflict.
    t.queue.schedule("mine-2");
    await vi.advanceTimersByTimeAsync(1000);
    expect(t.calls).toHaveLength(1);

    await t.queue.forceOverwrite("mine-2");
    expect(t.server.data).toBe("mine-2");
    expect(t.queue.status).toBe("saved");
  });

  it("retries transient failures with backoff and keeps the newest snapshot", async () => {
    let fail = true;
    const saved: string[] = [];
    const queue = new SaveQueue<string>({
      initialVersion: 1,
      debounceMs: 100,
      save: async (s) => {
        if (fail) throw new Error("offline");
        saved.push(s);
        return { version: 2 };
      },
    });

    queue.schedule("x");
    await vi.advanceTimersByTimeAsync(100);
    expect(queue.status).toBe("error");

    fail = false;
    await vi.advanceTimersByTimeAsync(1000); // first backoff step
    expect(saved).toEqual(["x"]);
    expect(queue.status).toBe("saved");
  });
});
