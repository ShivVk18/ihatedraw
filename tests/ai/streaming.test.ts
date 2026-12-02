import { describe, expect, it, vi } from "vitest";
import { IncrementalEventParser } from "@/ai/stream-protocol";
import { IncrementalLayoutCoordinator } from "@/ai/incremental-layout";
import { StreamingConstructionSession } from "@/ai/streaming-session";
import { DEFAULT_CONSTRUCTION_PREFS } from "@/ai/construction-prefs";

describe("IncrementalEventParser", () => {
  it("emits first node immediately before generation finishes and ignores partial JSON", () => {
    const parser = new IncrementalEventParser();

    // Partial chunk: nothing emitted yet
    expect(parser.push('{"type":"node_created","node":{"id":"n1",')).toEqual([]);

    // Complete first line + malformed line
    const events1 = parser.push('"label":"API","shape":"rectangle"}}\n{broken json\n');
    expect(events1).toHaveLength(1);
    expect(events1[0].type).toBe("node_created");
    if (events1[0].type === "node_created") {
      expect(events1[0].node.id).toBe("n1");
    }

    // Flush remaining completed event
    parser.push('{"type":"generation_completed"}');
    const flushed = parser.flush();
    expect(flushed).toHaveLength(1);
    expect(flushed[0].type).toBe("generation_completed");
  });

  it("deduplicates repeated node_created and edge_created events", () => {
    const parser = new IncrementalEventParser();
    const events = parser.push(
      [
        '{"type":"node_created","node":{"id":"a","label":"A"}}',
        '{"type":"node_created","node":{"id":"a","label":"A duplicate"}}',
        '{"type":"edge_created","edge":{"from":"a","to":"b"}}',
        '{"type":"edge_created","edge":{"from":"a","to":"b"}}',
      ].join("\n") + "\n",
    );
    expect(events).toHaveLength(2);
  });
});

describe("IncrementalLayoutCoordinator", () => {
  it("prevents node collisions and waits for missing edge endpoints", () => {
    const layout = new IncrementalLayoutCoordinator({ x: 100, y: 100 });

    // Edge arrives before endpoints exist -> buffered
    expect(layout.addEdge({ from: "n1", to: "n2", label: "calls" })).toBe(false);
    expect(layout.getPendingEdgeCount()).toBe(1);

    // Add overlapping coordinates manually; coordinator must nudge n2
    const r1 = layout.addNode({ id: "n1", label: "N1", shape: "rectangle", x: 0, y: 0 });
    expect(r1?.readyEdges).toHaveLength(0);

    const r2 = layout.addNode({ id: "n2", label: "N2", shape: "rectangle", x: 0, y: 0 });
    expect(r2).not.toBeNull();
    expect(r2!.positioned.x).not.toBe(r1!.positioned.x);
    // Pending edge is released now that both n1 and n2 exist
    expect(r2!.readyEdges).toHaveLength(1);
    expect(layout.getPendingEdgeCount()).toBe(0);

    const reconciled = layout.reconcileFinalLayout("flowchart");
    expect(reconciled.get("n1")!.y).toBeLessThan(reconciled.get("n2")!.y);
  });
});

describe("StreamingConstructionSession", () => {
  it("renders first node immediately, buffers on pause, and resumes cleanly", async () => {
    const onUpsert = vi.fn();
    const onStatus = vi.fn();

    const session = new StreamingConstructionSession(
      "diagram",
      { ...DEFAULT_CONSTRUCTION_PREFS, style: "instant" },
      false,
      {
        onUpsertElements: onUpsert,
        onRemoveElements: vi.fn(),
        onCursorUpdate: vi.fn(),
        onStatusChange: onStatus,
      },
    );

    session.enqueueEvent({
      type: "node_created",
      node: { id: "n1", label: "Client", shape: "rectangle" },
    });
    // First node rendered before stream finishes
    expect(onUpsert).toHaveBeenCalledTimes(1);
    expect(session.getConstructedIds().length).toBeGreaterThan(0);

    // Pause buffers incoming events without stopping stream
    session.pause();
    expect(session.getStatus()).toBe("paused");
    session.enqueueEvent({
      type: "node_created",
      node: { id: "n2", label: "Server", shape: "rectangle" },
    });
    expect(session.getBufferedCount()).toBe(1);
    expect(onUpsert).toHaveBeenCalledTimes(1);

    // Resume flushes buffered events
    session.resume();
    session.markStreamCompleted();
    await vi.waitFor(() => expect(session.getStatus()).toBe("completed"));
    expect(onUpsert.mock.calls.length).toBeGreaterThanOrEqual(2);
  });

  it("clears queue and hides cursor on cancel", () => {
    const onCursor = vi.fn();
    const onStatus = vi.fn();

    const session = new StreamingConstructionSession(
      "diagram",
      DEFAULT_CONSTRUCTION_PREFS,
      false,
      {
        onUpsertElements: vi.fn(),
        onRemoveElements: vi.fn(),
        onCursorUpdate: onCursor,
        onStatusChange: onStatus,
      },
    );

    session.cancel();
    expect(session.getStatus()).toBe("cancelled");
    expect(onCursor).toHaveBeenLastCalledWith(expect.objectContaining({ visible: false }));
    expect(onStatus).toHaveBeenLastCalledWith("cancelled");
  });
});
