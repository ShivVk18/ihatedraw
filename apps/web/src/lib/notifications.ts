import { toast, type ExternalToast } from "sonner";

const ERROR_DEDUPE_MS = 4000;
const recentToastTimestamps = new Map<string, number>();

/**
 * Strips potential API keys, bearer tokens, stack traces, and internal noise
 * from error messages before displaying them in user-facing toasts.
 */
export function sanitizeErrorMessage(err: unknown, fallback = "Please try again."): string {
  let raw = "";
  if (typeof err === "string") {
    raw = err;
  } else if (err && typeof err === "object" && "message" in err && typeof (err as { message?: unknown }).message === "string") {
    raw = (err as { message: string }).message;
  }

  if (!raw.trim()) return fallback;

  // Strip multi-line JS stack traces
  const firstLine = raw.split(/\r?\n\s+at\s+/)[0] ?? raw;

  const redacted = firstLine
    .replace(/\bsk-ant-[A-Za-z0-9_-]{6,}\b/g, "[redacted-key]")
    .replace(/\bsk-[A-Za-z0-9_-]{6,}\b/g, "[redacted-key]")
    .replace(/\bAIza[A-Za-z0-9_-]{6,}\b/g, "[redacted-key]")
    .replace(/\bBearer\s+[A-Za-z0-9._~+/=-]{6,}/gi, "Bearer [redacted]")
    .replace(/\s+/g, " ")
    .trim();

  if (!redacted) return fallback;
  return redacted.length > 180 ? `${redacted.slice(0, 177)}…` : redacted;
}

export function resetNotificationDedupe(): void {
  recentToastTimestamps.clear();
}

export function shouldEmitToast(key: string, now = Date.now(), cooldownMs = ERROR_DEDUPE_MS): boolean {
  const prev = recentToastTimestamps.get(key);
  if (prev !== undefined && now - prev < cooldownMs) {
    return false;
  }
  recentToastTimestamps.set(key, now);
  // Keep map bounded
  if (recentToastTimestamps.size > 50) {
    for (const [k, ts] of recentToastTimestamps) {
      if (now - ts >= cooldownMs) recentToastTimestamps.delete(k);
    }
  }
  return true;
}

export const notify = {
  success(message: string, options?: ExternalToast) {
    return toast.success(message, { duration: 3500, ...options });
  },
  error(message: string, options?: ExternalToast) {
    return toast.error(message, { duration: 6500, ...options });
  },
  warning(message: string, options?: ExternalToast) {
    return toast.warning(message, { duration: 5000, ...options });
  },
  info(message: string, options?: ExternalToast) {
    return toast.info(message, { duration: 4000, ...options });
  },
  loading(message: string, options?: ExternalToast) {
    return toast.loading(message, options);
  },
};

export function notifyError(
  err: unknown,
  title = "Something went wrong",
  options?: ExternalToast & { dedupeKey?: string },
): string | number | undefined {
  if (process.env.NODE_ENV !== "production") {
    console.error(`[SketchDoc] ${title}`, err);
  }
  const description = options?.description ?? sanitizeErrorMessage(err);
  const key = options?.dedupeKey ?? `${title}::${description}`;
  if (!options?.id && !shouldEmitToast(key)) {
    return undefined;
  }
  return notify.error(title, {
    ...options,
    id: options?.id ?? key,
    description,
  });
}
