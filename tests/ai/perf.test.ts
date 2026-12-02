import { describe, expect, it, vi } from "vitest";
import { GenerationMetricsTracker } from "@/ai/perf-metrics";
import { IncrementalEventParser } from "@/ai/stream-protocol";
import { IncrementalLayoutCoordinator, compileNodeElements, compileEdgeElements } from "@/ai/incremental-layout";
import { StreamingConstructionSession } from "@/ai/streaming-session";
import { DEFAULT_CONSTRUCTION_PREFS } from "@/ai/construction-prefs";

describe("GenerationMetricsTracker & latency optimization", () => {
  it("records all required latency metrics accurately", () => {
    const tracker = new GenerationMetricsTracker(1000);
    tracker.markFirstToken(1120);
    tracker.markFirstValidEvent(1180);
    tracker.markFirstVisibleNode(1200);
    tracker.addLayoutTime(1.45);
    tracker.recordQueueDepth(4);
    tracker.markModelCompleted(1850);
    const snap = tracker.finish(2100);

    expect(snap).toEqual({
      time_to_first_token: 120,
      time_to_first_valid_event: 180,
      time_to_first_visible_node: 200,
      total_model_generation_time: 850,
      total_layout_time: 1.45,
      total_generation_time: 1100,
      event_queue_depth: 4,
    });
  });

  it("tracks queue depth and first visible node during streaming", async () => {
    const metrics = new GenerationMetricsTracker();
    const session = new StreamingConstructionSession(
      "diagram",
      { ...DEFAULT_CONSTRUCTION_PREFS, style: "instant" },
      false,
      {
        onUpsertElements: vi.fn(),
        onRemoveElements: vi.fn(),
        onCursorUpdate: vi.fn(),
        onStatusChange: vi.fn(),
      },
      { qualityMode: "fast", metrics },
    );

    session.enqueueEvent({
      type: "node_created",
      node: { id: "n1", label: "Gateway", shape: "rectangle" },
    });
    session.pause();
    session.enqueueEvent({
      type: "node_created",
      node: { id: "n2", label: "Auth", shape: "rectangle" },
    });
    session.enqueueEvent({
      type: "node_created",
      node: { id: "n3", label: "DB", shape: "ellipse" },
    });
    session.resume();
    session.markStreamCompleted();

    await vi.waitFor(() => expect(session.getStatus()).toBe("completed"));
    const snap = metrics.snapshot();
    expect(snap.time_to_first_visible_node).not.toBeNull();
    expect(snap.event_queue_depth).toBeGreaterThanOrEqual(2);
    expect(snap.total_generation_time).not.toBeNull();
  });

  it("parses and lays out a 50-node diagram in under 50ms", () => {
    const lines: string[] = [];
    for (let i = 0; i < 50; i++) {
      lines.push(JSON.stringify({ type: "node_created", node: { id: `n${i}`, label: `Node ${i}` } }));
    }
    for (let i = 0; i < 49; i++) {
      lines.push(JSON.stringify({ type: "edge_created", edge: { from: `n${i}`, to: `n${i + 1}` } }));
    }

    const t0 = performance.now();
    const parser = new IncrementalEventParser();
    const events = parser.push(lines.join("\n") + "\n");
    const layout = new IncrementalLayoutCoordinator();
    for (const ev of events) {
      if (ev.type === "node_created") {
        const res = layout.addNode(ev.node);
        if (res) compileNodeElements(res.positioned);
      } else if (ev.type === "edge_created" && layout.addEdge(ev.edge)) {
        const f = layout.getNode(ev.edge.from)!;
        const t = layout.getNode(ev.edge.to)!;
        compileEdgeElements(ev.edge, f, t);
      }
    }
    layout.reconcileFinalLayout("flowchart");
    const elapsed = performance.now() - t0;

    expect(events).toHaveLength(99);
    expect(elapsed).toBeLessThan(50);
  });
});
