/**
 * Generation performance instrumentation.
 * Records timing and queue-depth metrics without storing prompt content or API keys.
 */
export interface GenerationMetricsSnapshot {
  time_to_first_token: number | null;
  time_to_first_valid_event: number | null;
  time_to_first_visible_node: number | null;
  total_model_generation_time: number | null;
  total_layout_time: number;
  total_generation_time: number | null;
  event_queue_depth: number;
}

export class GenerationMetricsTracker {
  private readonly startedAt: number;
  private firstTokenAt: number | null = null;
  private firstValidEventAt: number | null = null;
  private firstVisibleNodeAt: number | null = null;
  private modelCompletedAt: number | null = null;
  private finishedAt: number | null = null;
  private layoutTimeMs = 0;
  private peakQueueDepth = 0;

  constructor(now = typeof performance !== "undefined" ? performance.now() : Date.now()) {
    this.startedAt = now;
  }

  markFirstToken(now = typeof performance !== "undefined" ? performance.now() : Date.now()): void {
    if (this.firstTokenAt === null) this.firstTokenAt = now;
  }

  markFirstValidEvent(now = typeof performance !== "undefined" ? performance.now() : Date.now()): void {
    if (this.firstValidEventAt === null) this.firstValidEventAt = now;
  }

  markFirstVisibleNode(now = typeof performance !== "undefined" ? performance.now() : Date.now()): void {
    if (this.firstVisibleNodeAt === null) this.firstVisibleNodeAt = now;
  }

  markModelCompleted(now = typeof performance !== "undefined" ? performance.now() : Date.now()): void {
    if (this.modelCompletedAt === null) this.modelCompletedAt = now;
  }

  addLayoutTime(ms: number): void {
    if (ms > 0) this.layoutTimeMs += ms;
  }

  recordQueueDepth(depth: number): void {
    if (depth > this.peakQueueDepth) this.peakQueueDepth = depth;
  }

  finish(now = typeof performance !== "undefined" ? performance.now() : Date.now()): GenerationMetricsSnapshot {
    if (this.finishedAt === null) this.finishedAt = now;
    return this.snapshot();
  }

  snapshot(): GenerationMetricsSnapshot {
    const round = (v: number | null) => (v === null ? null : Math.max(0, Math.round(v - this.startedAt)));
    return {
      time_to_first_token: round(this.firstTokenAt),
      time_to_first_valid_event: round(this.firstValidEventAt),
      time_to_first_visible_node: round(this.firstVisibleNodeAt),
      total_model_generation_time: round(this.modelCompletedAt),
      total_layout_time: Math.round(this.layoutTimeMs * 100) / 100,
      total_generation_time: round(this.finishedAt),
      event_queue_depth: this.peakQueueDepth,
    };
  }
}
