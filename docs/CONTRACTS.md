# Outpost — Contracts

Public interfaces between agents. Consumers code against what is listed here, or against a typed `*.mock.ts` until it lands. Only the owner of a section edits it. Everyone else adds entries under **Requests**.

Package import names: `@outpost/<package>`. A deep import of a file that is not listed in a package's `exports` is a contract violation.

---

## Phase 1 baseline (Orchestrator)

These are the entry points created by the monorepo move. They are the current `src/` modules, moved without API changes, and they are the starting surface each agent inherits.

| Package | Entry points (`exports`) | Owner from Wave 1 |
|---|---|---|
| `@outpost/core` | `./canvas-types` (CanvasElement, SceneData, BinaryFiles, …), `./contracts` (Zod DTOs, FOLDER_COLORS, FOLDER_ICONS, …) | A |
| `@outpost/ai` | `./*` → `src/*.ts` (config: provider presets, model routing and construction-pref defaults; schema, prompts, providers, elk-layout, layout, compiler, render, graph-validator, diagram-model, diagram-session, diagram-placement, streaming-session, construction-controller, incremental-layout, text-measure, geometry-check, connector-path, stream-protocol, perf-metrics, design-tokens), `./commands/*` | A |
| `@outpost/db` | `.` → `{ db, createDb, Prisma types }`; `./client` and `./enums` → generated Prisma client and enums. Plain Node, with **no** `server-only` guard (ADR-006). | C |
| `@outpost/ui` | `./components/*` (shadcn + DS components), `./lib/utils` (`cn`) | B |
| `@outpost/canvas-kit` | `./collab/yjs-room` (`YjsCollabRoom`, `pickPeerColor`, `AwarenessPeer`), `./collab/LiveCursors`, `./collab/CommentsOverlay`, `./collab/ShareDialog`, `./bindings` (arrow binding geometry) | B (`yjs-room` protocol shared with C) |
| `@outpost/config` | `./eslint` (shared flat config), `tsconfig/base.json`, `tsconfig/nextjs.json`, `tsconfig/library.json` | Orchestrator |

Realtime protocol (unchanged in Phase 1): Hocuspocus document name `drawing:<drawingId>`, auth token is the drawing's `shareToken`, Y.Map `"elements"` keyed by element id.

---

## From Agent A
_Empty. To be published before Wave 1 coding: `generateDiagram`, `layoutDiagram`, `toCanvasElements`, `animateInsert`, the Diagram Zod schema, and the agent op schemas._

## From Agent B
_Empty. To be published before Wave 1 coding: the design token names, the tool dock and composer component APIs, and the canvas-kit `CanvasHandle` (setActiveTool, scrollToContent, insertElements)._

## From Agent C
_Wave 1, proposed 2026-12-05. Status: **draft until the plan is approved**. Consumers code against `*.mock.ts` until each item is marked "landed"._

Conventions: JSON over `/api/**`; errors keep today's `ApiErrorBody` (`{ error: { code, message, details? } }`) with `401 UNAUTHENTICATED`, `403 FORBIDDEN`, `404 NOT_FOUND`, `409 VERSION_CONFLICT`, `413 PAYLOAD_TOO_LARGE`, `415 UNSUPPORTED_MEDIA_TYPE`. Schema names in *italics* are requested from Agent A for `@outpost/core/contracts` (see Requests). Every app route works for anonymous (device) sessions unless marked **signed-in**.

### Session helpers — `apps/web/src/lib/auth/session.ts` (server-only)
```ts
type OrgRole = "owner" | "admin" | "member" | "guest";
type BoardRole = "OWNER" | "EDITOR" | "COMMENTER" | "VIEWER";

interface SessionUser { id: string; name: string; email: string | null; image: string | null;
  isAnonymous: boolean; profile: UserProfile /* core: UserProfileDTO */ }
interface AppSession {
  user: SessionUser;
  sessionId: string;
  organizationId: string | null;   // active org (null until the first write for a new device)
  workspaceId: string | null;      // active workspace
  orgRole: OrgRole | null;
  claimable: { userId: string } | null; // "claim your boards" hint
}

/** Reads the session; never creates one. No arg → `await headers()` (RSC, route handlers, server actions). */
getSession(headers?: Headers): Promise<AppSession | null>;
/** Route handlers / server actions only: returns the session, creating an anonymous one (and upgrading a legacy `sketchai_uid` cookie) if needed. */
ensureSession(req: Request): Promise<{ session: AppSession; setCookie: string[] }>;
/** Throws 401. `allowAnonymous` defaults to true. */
requireUser(headers?: Headers, opts?: { allowAnonymous?: boolean }): Promise<AppSession>;
/** Throws 401/403 unless the user's role in `organizationId` is ≥ `min` (owner > admin > member > guest). */
requireOrgRole(organizationId: string, min: OrgRole, headers?: Headers): Promise<AppSession & { orgRole: OrgRole }>;
/** Throws 403/404. Returns the effective role. */
requireBoardAccess(session: AppSession | null, boardId: string, min: BoardRole, opts?: { shareToken?: string | null }): Promise<BoardRole>;
/** Ensures the personal org + default workspace exist for this user; returns the workspace id. */
ensureWorkspace(session: AppSession): Promise<string>;
```
Route wrapper `handler()` in `apps/web/src/server/http.ts` keeps its shape and adds `session`: `fn({ req, ctx, userId, session })`.

Browser auth client — `apps/web/src/lib/auth/client.ts`: `authClient` (Better Auth React client with the `anonymous`, `organization` and `emailOTP` plugins). B uses it for sign-in, sign-out, the org switcher, invites and accepting invitations: `authClient.signIn.social({ provider: "google" })`, `authClient.emailOtp.sendVerificationOtp`, `authClient.signIn.emailOtp`, `authClient.organization.{create, inviteMember, acceptInvitation, setActive, listMembers}`, `authClient.useSession()`.

### API routes (new in Wave 1)
| Method | Path | Body / query → response | Notes |
|---|---|---|---|
| * | `/api/auth/[...all]` | Better Auth handler | sign-in, OTP, Google callback, orgs, invitations |
| GET | `/api/me` | → *`MeDTO`* `{ user, profile, organization, workspace, orgRole, memberships[], claim: ClaimSummaryDTO \| null }` | B's app shell and onboarding |
| PATCH | `/api/me/profile` | *`updateProfileSchema`* `{ useCase?, field?, level?, language?, liteMode?, onboarded?: true }` → *`UserProfileDTO`* | Works for anonymous users; copied over on claim |
| GET | `/api/workspaces` | → *`WorkspaceDTO`*`[]` (across the user's orgs) | |
| POST | `/api/workspaces/active` | *`setActiveWorkspaceSchema`* `{ workspaceId }` → *`MeDTO`* | Sets the org and workspace on the session |
| GET | `/api/claim` | → *`ClaimSummaryDTO`* `{ boards: number, folders: number, titles: string[] }` or 204 | Signed-in |
| POST | `/api/claim` | *`claimBoardsSchema`* `{ workspaceId }` → *`ClaimResultDTO`* `{ boards, folders }` | Signed-in; idempotent |
| DELETE | `/api/claim` | → 204 | Dismiss the hint |
| POST | `/api/uploads` | *`createUploadSchema`* `{ purpose: "board-file" \| "thumbnail" \| "cover", boardId?, folderId?, fileId?, mime, bytes }` → *`UploadTicketDTO`* `{ assetId, url, method: "PUT", headers, expiresAt }` | Limits: `MAX_FILE_BYTES`, `MAX_THUMBNAIL_BYTES`, `ALLOWED_FILE_MIME_TYPES` |
| POST | `/api/uploads/:assetId/complete` | → *`UploadCompleteDTO`* `{ assetId, url }` (+ `DrawingMetaDTO` for thumbnails, `FolderDTO` for covers) | 400 if the object is missing or the size/type mismatch |
| POST | `/api/realtime/token` | *`realtimeTokenRequestSchema`* `{ boardId, shareToken? }` → *`RealtimeTokenDTO`* `{ token, url, documentName, role, expiresAt }` | |
| GET/PUT | `/api/storage/local/[...key]?sig&exp` | raw bytes | **dev/test only** (fs driver); 404 in production |
| * | `/api/boards/**` | same handlers, bodies and DTOs as `/api/drawings/**` | `/api/drawings/**` stays until B switches (removed in Wave 2) |

**Changed behaviour on existing routes:**
- All routes scope to the **active workspace** (not the device).
- `GET …/files/:fileId` and `GET …/thumbnail` return **302 to a signed URL** (the URL in the DTO doesn't change, so `<img src>` keeps working).
- `PUT …/files/:fileId` and `PUT …/thumbnail` still work up to 4 MB (the Vercel body limit); use `/api/uploads` above that, and for everything once B switches.
- `GET /api/settings` and `PATCH /api/settings` read and write `Workspace.name`.
- `DrawingMetaDTO` gains `workspaceId`, `mode`, `field`, `language` (via A).

### Storage API — `@outpost/storage`
```ts
interface BlobStore {
  put(key: string, data: Uint8Array, opts?: { contentType?: string }): Promise<void>;
  get(key: string): Promise<Buffer | null>;
  head(key: string): Promise<{ bytes: number; contentType: string | null } | null>;
  copy(fromKey: string, toKey: string): Promise<void>;
  delete(key: string): Promise<void>;
  deletePrefix(prefix: string): Promise<void>;
  signPut(key: string, opts: { contentType: string; contentLength: number; expiresIn?: number /* s, default 300 */ }):
    Promise<{ url: string; method: "PUT"; headers: Record<string, string>; expiresAt: string }>;
  signGet(key: string, opts?: { expiresIn?: number; contentType?: string; download?: string }): Promise<string>;
}
getBlobStore(): BlobStore;              // STORAGE_DRIVER = "fs" (default) | "r2"
storageKeys: { boardFile(boardId, fileId), thumbnail(boardId, stamp), cover(folderId, stamp), boardPrefix(boardId) };
```
Server-only. Agent A's worker (Wave 2) reads canvas images through `signGet`, never the bucket directly.

### DB access functions — `@outpost/db` (plain Node; for realtime and Agent A's worker)
```ts
getUserProfile(userId: string): Promise<{ useCase; field; level; language; liteMode } | null>; // A's context block (§6)
getBoardContext(boardId: string): Promise<{ id; title; workspaceId; mode; field; language; sceneData } | null>;
resolveBoardRole(userId: string | null, boardId: string, opts?: { shareToken?: string | null }): Promise<BoardRole | null>;
```
More functions (AgentRun, Usage, CanvasState) are published with Wave 2.

### Realtime protocol (replaces the Phase 1 baseline)
- URL `NEXT_PUBLIC_COLLAB_WS_URL` (`wss://rt.<domain>` in production, `ws://localhost:1234` in dev). Document name **`board:<boardId>`** (`drawing:<id>` accepted until Wave 2).
- Token: the `RealtimeTokenDTO.token` from `POST /api/realtime/token`, a JWT (HS256, `REALTIME_JWT_SECRET`) with `{ sub: userId, bid: boardId, role: BoardRole, name, exp: now+600 }`. Pass it as the HocuspocusProvider `token` **as an async function**, so every reconnect fetches a fresh one.
- Server: an invalid, expired or mismatched token → the connection is rejected (provider `onAuthenticationFailed`). VIEWER/COMMENTER → read-only (updates are ignored). Awareness is unchanged: `user: { name, color, cursor, aiCursor }`.
- Rooms may now be opened for **private** boards too (the token proves access). Y.Map `"elements"` is unchanged. No server persistence in Wave 1: the REST scene save stays the source of truth.

### Seed
`pnpm db:seed` (idempotent): `demo@outpost.local` (sign in with an email code; the code is logged in dev), org "Demo Team" (demo is owner, plus `teammate@outpost.local`), 3 boards (biology, business, tech), 1 image asset, and an anonymous device user with 2 boards for the claim flow.

## Requests
_Format: `- [from X → owner Y] what is needed, why, by which wave.`_

- [from C → owner A] Add to `@outpost/core/contracts` by Wave 1 (C codes against local types until then): `USE_CASES`, `LEVELS` (`school | college | professional`), `LANGUAGES` (at least `en`, `hi`, `hi-Latn` for Hinglish), `BOARD_MODES` (`study | teaching | research | team | tech | business | design | personal`), `UserProfileDTO`, `updateProfileSchema`, `MeDTO`, `WorkspaceDTO`, `setActiveWorkspaceSchema`, `ClaimSummaryDTO`, `claimBoardsSchema`, `ClaimResultDTO`, `createUploadSchema`, `UploadTicketDTO`, `UploadCompleteDTO`, `realtimeTokenRequestSchema`, `RealtimeTokenDTO`, `OrgRole`, `BoardRole` (adds `COMMENTER`); `DrawingMetaDTO` + `workspaceId`, `mode`, `field`, `language` (a `Board*` alias is fine). Shapes as in "From Agent C". Wave 1.
- [from C → owner B] Realtime client (`canvas-kit/collab/yjs-room.ts`): accept `token` as `() => Promise<string>` (fetch from `POST /api/realtime/token`), use the document name `board:<id>`, and open the room for private boards when the user has access. Wave 1, after C milestone 9.
- [from C → owner B] IndexedDB rename (ADR-008): `sketchai_local` → `outpost_local_<userId>` (copy then delete the old DB; namespace by user; clear on sign-out, because of shared devices), `sketchai_yjs_<id>` → `outpost_yjs_<id>`, and the `sketchai:pending-prompt:` sessionStorage prefix. C's legacy-cookie upgrade keeps the same user id, so cached board ids stay valid. Wave 1.
- [from C → owner B] The `api-client` switches image and thumbnail uploads to `POST /api/uploads` → PUT → `complete` (the old PUT routes only take 4 MB on Vercel); handle `401` (session expired → re-run `ensureSession` via any GET); sign-in screen, claim banner (`MeDTO.claim`), onboarding calls `PATCH /api/me/profile`. Wave 1.
- [from C → Orchestrator] Root `package.json` scripts: `db:seed`, `db:down` (passthrough to `@outpost/db`), `test:int` (`turbo run test:int`). `turbo.json`: a `test:int` task (depends on `^db:generate`, not cached), and `globalPassThroughEnv` += `DIRECT_DATABASE_URL`, `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL`, `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `RESEND_API_KEY`, `EMAIL_FROM`, `STORAGE_DRIVER`, `STORAGE_SIGNING_SECRET`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`, `REALTIME_JWT_SECRET`, `REALTIME_ALLOWED_ORIGINS`. Wave 1, before C milestone 1.
- [from C → Orchestrator] Ownership confirmations: (a) C edits `.env.example` (the env documentation is part of C's task); (b) C adds dependencies to `apps/web/package.json` (`better-auth`, `jose`, `@outpost/storage`) and edits `apps/web/vitest.config.mts` to add an integration project; (c) a platform e2e folder `apps/web/e2e/platform/**` owned by C (the second-device check), sharing B's Playwright config; (d) Better Auth's `prismaAdapter(db)` in `apps/web/src/lib/auth/server.ts` is acceptable under "only packages/db touches Prisma" (no hand-written queries outside `packages/db`). Wave 1.
