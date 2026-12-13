import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TrailingWriter } from "./trailing-writer";

describe("TrailingWriter", () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  const setup = () => {
    const write = vi.fn<(v: number) => void>();
    return { write, writer: new TrailingWriter<number>({ waitMs: 300, maxWaitMs: 2000, write }) };
  };

  it("writes only the latest value once the burst pauses", () => {
    const { write, writer } = setup();
    for (let i = 1; i <= 20; i++) {
      writer.schedule(i);
      vi.advanceTimersByTime(45);
    }
    expect(write).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(write.mock.calls).toEqual([[20]]);
  });

  it("still writes during a burst that never pauses", () => {
    const { write, writer } = setup();
    for (let i = 0; i < 100; i++) {
      writer.schedule(i);
      vi.advanceTimersByTime(45);
    }
    expect(write).toHaveBeenCalledTimes(2); // 4.5 s of dragging
  });

  it("flushes at once and does not write the same value again", () => {
    const { write, writer } = setup();
    writer.schedule(7);
    writer.flush();
    writer.flush();
    vi.advanceTimersByTime(5000);
    expect(write.mock.calls).toEqual([[7]]);
  });
});
