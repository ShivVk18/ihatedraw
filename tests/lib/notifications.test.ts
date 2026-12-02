import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockToast } = vi.hoisted(() => ({
  mockToast: {
    success: vi.fn(() => "toast-success"),
    error: vi.fn(() => "toast-error"),
    warning: vi.fn(() => "toast-warning"),
    info: vi.fn(() => "toast-info"),
    loading: vi.fn(() => "toast-loading"),
  },
}));

vi.mock("sonner", () => ({
  toast: mockToast,
}));

import {
  notify,
  notifyError,
  resetNotificationDedupe,
  sanitizeErrorMessage,
  shouldEmitToast,
} from "@/lib/notifications";

describe("Global toast notification system", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetNotificationDedupe();
  });

  it("redacts API keys, bearer tokens, and stack traces from error messages", () => {
    expect(
      sanitizeErrorMessage(
        new Error(
          "Invalid key AIzaSyD1234567890abcdef and sk-proj-secret123456 with Bearer tok_abc123\n    at foo (file.ts:1:2)",
        ),
      ),
    ).toBe("Invalid key [redacted-key] and [redacted-key] with Bearer [redacted]");

    expect(sanitizeErrorMessage(new Error("sk-ant-api03-verysecretkey12345"))).toBe("[redacted-key]");
    expect(sanitizeErrorMessage(null, "Fallback")).toBe("Fallback");
  });

  it("exposes success, error, warning, and info variants with appropriate durations", () => {
    notify.success("Saved");
    expect(mockToast.success).toHaveBeenCalledWith("Saved", { duration: 3500 });

    notify.error("Failed");
    expect(mockToast.error).toHaveBeenCalledWith("Failed", { duration: 6500 });

    notify.warning("Offline");
    expect(mockToast.warning).toHaveBeenCalledWith("Offline", { duration: 5000 });

    notify.info("Cancelled");
    expect(mockToast.info).toHaveBeenCalledWith("Cancelled", { duration: 4000 });
  });

  it("deduplicates repeated identical error notifications within the cooldown window", () => {
    expect(shouldEmitToast("autosave::Network error", 1000, 4000)).toBe(true);
    expect(shouldEmitToast("autosave::Network error", 2500, 4000)).toBe(false);
    expect(shouldEmitToast("autosave::Network error", 5500, 4000)).toBe(true);

    notifyError(new Error("Network error"), "Couldn’t save");
    notifyError(new Error("Network error"), "Couldn’t save");
    expect(mockToast.error).toHaveBeenCalledTimes(1);

    // Distinct error emits normally
    notifyError(new Error("Timeout"), "Couldn’t save");
    expect(mockToast.error).toHaveBeenCalledTimes(2);
  });
});
