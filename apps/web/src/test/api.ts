/**
 * Calls route handlers directly, as a given device (signed cookie). No Next
 * server is needed: handlers are plain `(Request, ctx) => Response` functions.
 */
import { DEVICE_COOKIE, newDeviceUserId, signDeviceCookieValue } from "@/lib/auth/device";
import { ensureUser } from "@/server/services/user";

type Handler = (req: Request, ctx: { params: Promise<Record<string, string | string[]>> }) => Promise<Response>;

export interface Device {
  userId: string;
  cookie: string;
}

export async function newDevice(): Promise<Device> {
  const userId = newDeviceUserId();
  await ensureUser(userId);
  return { userId, cookie: `${DEVICE_COOKIE}=${encodeURIComponent(signDeviceCookieValue(userId))}` };
}

export async function call(
  handler: unknown,
  opts: {
    device?: Device | null;
    cookie?: string;
    method?: string;
    url?: string;
    params?: Record<string, string | string[]>;
    json?: unknown;
    body?: BodyInit;
    headers?: Record<string, string>;
  } = {},
): Promise<Response> {
  const headers = new Headers(opts.headers);
  const cookie = opts.cookie ?? opts.device?.cookie;
  if (cookie) headers.set("cookie", cookie);
  let body = opts.body;
  if (opts.json !== undefined) {
    headers.set("content-type", "application/json");
    body = JSON.stringify(opts.json);
  }
  const req = new Request(new URL(opts.url ?? "/api/test", "http://localhost:3600"), {
    method: opts.method ?? (body ? "POST" : "GET"),
    headers,
    body,
  });
  return (handler as Handler)(req, { params: Promise.resolve(opts.params ?? {}) });
}

export async function jsonOf<T = Record<string, unknown>>(res: Response): Promise<T> {
  return (await res.json()) as T;
}
