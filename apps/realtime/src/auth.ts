import { jwtVerify } from "jose";

export type BoardRole = "OWNER" | "EDITOR" | "COMMENTER" | "VIEWER";
const ROLES: readonly string[] = ["OWNER", "EDITOR", "COMMENTER", "VIEWER"];

export interface AuthContext {
  userId: string | null;
  boardId: string;
  role: BoardRole;
}

export class AuthError extends Error {}

/** Legacy path (until B ships the async token): `drawing:<id>` + the board's shareToken. */
export type LegacyLookup = (
  boardId: string,
) => Promise<{ visibility: "PRIVATE" | "SHARED"; shareToken: string | null; shareRole: BoardRole; deletedAt: Date | null } | null>;

const DEV_REALTIME_SECRET = "outpost-dev-realtime-secret";

export function realtimeSecret(env: NodeJS.ProcessEnv = process.env): Uint8Array {
  const v = env.REALTIME_JWT_SECRET;
  if (!v && env.NODE_ENV === "production" && env.SKETCHDOC_ALLOW_DEV_SECRETS !== "1") {
    throw new Error("REALTIME_JWT_SECRET is not set");
  }
  return new TextEncoder().encode(v || DEV_REALTIME_SECRET);
}

export function parseDocumentName(name: string): { kind: "board" | "drawing"; boardId: string } {
  const m = /^(board|drawing):([A-Za-z0-9_-]{1,64})$/.exec(name);
  if (!m) throw new AuthError("Unknown document");
  return { kind: m[1] as "board" | "drawing", boardId: m[2] };
}

/**
 * Auth on connect. A token from `POST /api/realtime/token` (HS256 JWT, 10 min,
 * `{ sub, bid, role }`) must match the document `board:<bid>`. VIEWER and
 * COMMENTER connect read-only. During the transition, `drawing:<id>` with the
 * board's raw share token is still accepted for SHARED boards.
 */
export async function authenticate(
  documentName: string,
  token: string,
  opts: { secret: Uint8Array; legacyLookup?: LegacyLookup },
): Promise<AuthContext> {
  const doc = parseDocumentName(documentName);
  if (token.split(".").length === 3) {
    let payload;
    try {
      ({ payload } = await jwtVerify(token, opts.secret, { algorithms: ["HS256"], audience: "sketchdoc-realtime" }));
    } catch {
      throw new AuthError("Invalid or expired token");
    }
    if (payload.bid !== doc.boardId) throw new AuthError("Token is for another board");
    if (typeof payload.sub !== "string" || typeof payload.role !== "string" || !ROLES.includes(payload.role)) {
      throw new AuthError("Malformed token");
    }
    return { userId: payload.sub, boardId: doc.boardId, role: payload.role as BoardRole };
  }
  if (doc.kind === "drawing" && opts.legacyLookup && token) {
    const board = await opts.legacyLookup(doc.boardId);
    if (board && !board.deletedAt && board.visibility === "SHARED" && board.shareToken && board.shareToken === token) {
      return { userId: null, boardId: doc.boardId, role: board.shareRole === "OWNER" ? "EDITOR" : board.shareRole };
    }
  }
  throw new AuthError("Not allowed");
}

export const isReadOnly = (role: BoardRole) => role === "VIEWER" || role === "COMMENTER";

/** Origins allowed to open a socket (REALTIME_ALLOWED_ORIGINS, comma-separated; `*` or empty = any). */
export function originAllowed(origin: string | undefined, allowList: string | undefined): boolean {
  const list = (allowList ?? "").split(",").map((s) => s.trim()).filter(Boolean);
  if (list.length === 0 || list.includes("*")) return true;
  if (!origin) return false;
  return list.some((entry) =>
    entry.startsWith("*.") ? new URL(origin).hostname.endsWith(entry.slice(1)) : entry === origin,
  );
}
