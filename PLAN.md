# PLAN

## Orchestrator — Phase 1: monorepo move, no behaviour change

**Goal (§10 Step 0.3):** move the app into a pnpm + Turborepo monorepo without changing what users see.
**Done when:**
- `pnpm dev` runs web and realtime together.
- Every current feature works.
- CI runs typecheck, lint and test.

**Status:** done and verified 2026-12-05; see docs/STATUS.md → "Health after Phase 1".
**Branch:** `chore/monorepo`, merged to `main` after verification. History is kept with `git mv`.

### Target layout after Phase 1

```
ihatedraw/                          (root package renamed "outpost")
├─ apps/
│  ├─ web/                          Next.js app; src/ kept as is (ADR-004)
│  │  ├─ src/app, drawing, workspace, local, server, lib/{api-client,notifications}.ts
│  │  ├─ src/ai/                    UI only: AIStudioPanel, AskSketchAIBar, AICommandPalette,
│  │  │                             AICursorOverlay, key-store (Zustand), construction-prefs (Dexie I/O)
│  │  ├─ src/server/db.ts           `import "server-only"; export * from "@outpost/db"` (ADR-006)
│  │  ├─ public/, components.json, next.config.ts, eslint.config.mjs, tsconfig.json, vitest.config.mts
│  └─ realtime/                     from server/collab-server.ts; runs with tsx; imports @outpost/db
├─ packages/
│  ├─ core/                         canvas-types.ts, contracts.ts          (ADR-005)
│  ├─ ai/                           src/ai logic + commands/ + __tests__/; new config.ts (see step 5)
│  ├─ db/                           prisma/ (schema + 3 migrations), prisma.config.ts, src/index.ts,
│  │                                src/generated/ (gitignored)
│  ├─ ui/                           src/components/ui/* + lib/utils.ts (cn)
│  ├─ canvas-kit/                   collab/{yjs-room,LiveCursors,CommentsOverlay,ShareDialog}, bindings.ts
│  └─ config/                       tsconfig/{base,nextjs,library}.json
├─ docs/                            OUTPOST.md (renamed, ADR-001), STATUS, CONTRACTS, DECISIONS
├─ .github/workflows/ci.yml
├─ package.json  pnpm-workspace.yaml  turbo.json  .env(.example)  PLAN.md  README.md
```

`packages/ui` and `packages/core` are not on the §10 Step 0 list. Both are needed so that packages never import from `apps/web`, which §5 forbids:
- `canvas-kit`'s collab UI imports the shadcn components.
- `ai` and `canvas-kit` both need the canvas element types.

The other §5 packages (`doc-kit`, `storage`, `integrations`, `apps/worker`) are created later by their owning agents.

### Steps (one commit each, so any step can be reverted)

1. **Workspace scaffolding.**
   - `pnpm-workspace.yaml` gets `packages: [apps/*, packages/*]` and keeps the existing `allowBuilds`.
   - Add `turbo` to the root devDeps and add `turbo.json` with these tasks:
     - `dev` (persistent, not cached)
     - `build` (depends on `^build` and `db:generate`)
     - `typecheck`, `lint`, `test` (each depends on `db:generate`)
     - `db:generate`
   - Root scripts become `turbo run <task>`. The root keeps `db:*` passthroughs (`pnpm --filter @outpost/db …`).
   - `packages/config` holds the shared tsconfig: strict, `moduleResolution: bundler`, and the current compiler options.
2. **Move the web app.** `git mv src public components.json next.config.ts eslint.config.mjs tsconfig.json vitest.config.mts → apps/web/`. Dependencies are split from the root `package.json` into `apps/web/package.json`; versions are unchanged. `@/*` still resolves to `./src/*`.
3. **`packages/db`.**
   - `git mv prisma prisma.config.ts → packages/db/`.
   - The generator output changes to `packages/db/src/generated/prisma` (gitignored).
   - `src/index.ts` holds today's `db.ts` without `server-only`.
   - `apps/web/src/server/db.ts` becomes the guarded re-export, and the 7 `@/generated/prisma` imports become `@outpost/db/client`.
   - The migrations folder moves byte-for-byte, so `_prisma_migrations` checksums still match and no new migration is created.
4. **`packages/core`.** `git mv` `drawing/canvas-types.ts` and `lib/contracts.ts`. Every `@/drawing/canvas-types` and `@/lib/contracts` import is rewritten by a codemod (`sed` over the import paths only).
5. **`packages/ai`.**
   - `git mv` every non-React file and `commands/` and `__tests__/`.
   - Pure types and constants are split out of `key-store.ts` and `construction-prefs.ts` into `packages/ai/src/config.ts`: `AIProviderId`, `GenerationQualityMode`, `AI_PROVIDERS`, the model constants, `resolveModelForQuality`, `isHigherLatencyModel`, `AIConstructionPreferences`, `DEFAULT_CONSTRUCTION_PREFS`, and `isReducedMotionActive`.
   - The web copies of `key-store.ts` and `construction-prefs.ts` keep `useBYOKStore` and `load/saveConstructionPrefs`, and re-export the rest, so their importers stay unchanged.
   - This is the only step that edits code beyond import paths.
6. **`packages/ui`.** `git mv components/ui` and `lib/utils.ts`. `globals.css` gains `@source "../../../../packages/ui/src"`, plus the same for `canvas-kit`, so Tailwind 4 still finds their classes. This needs a visual check (see Verification).
7. **`packages/canvas-kit`.** `git mv collab/*` and `drawing/bindings.ts`. The ai test that imports `bindings` gets `@outpost/canvas-kit` as a devDependency.
8. **`apps/realtime`.** `git mv server/collab-server.ts → apps/realtime/src/server.ts` and import `@outpost/db`. This fixes the startup crash (STATUS debt #1). Scripts: `dev` is `tsx watch src/server.ts`; `start` is `tsx src/server.ts`.
9. **Env (ADR-007).**
   - `next.config.ts` calls `loadEnvConfig` on the repo root and sets `transpilePackages: ["@outpost/*" packages]`. The existing Tailwind turbopack rule stays.
   - `prisma.config.ts` and realtime load the root `.env` with `dotenv`.
   - Add `COLLAB_PORT` and `NEXT_PUBLIC_COLLAB_WS_URL` to `.env.example`.
10. **Vercel.** `vercel-build` moves to `apps/web`. It runs `prisma migrate deploy` through the db package, then `next build`. The Vercel project's **Root Directory must change to `apps/web`** in the dashboard. That is a manual step for you; I'll list it in the PR.
11. **CI.** `.github/workflows/ci.yml` runs on PRs and on pushes to `main`:
    - pnpm 11 and Node 20 with the pnpm cache
    - `pnpm install --frozen-lockfile`
    - `pnpm turbo run typecheck lint test`
    - No Postgres is needed, because current tests are pure.
12. **Docs.**
    - Rename `docs/OUTPOST_ORCHESTRATOR.md` to `docs/OUTPOST.md`.
    - README: remove the `pnpm db:seed` line, fix the scripts table (drop `test:e2e`, add `pnpm dev` = web + realtime), and update the architecture tree.
    - Add `.pnpm-store/` to `.gitignore`. It is currently untracked in the repo root.

### Verification before merge
- `pnpm install --frozen-lockfile` works from a clean clone.
- `pnpm typecheck && pnpm lint && pnpm test` pass, with 34/34 tests, the same as the baseline.
- `pnpm build` passes for `apps/web`.
- `pnpm dev` starts web on :3000 and realtime on :1234. Realtime logs "listening" (it crashes today).
- Smoke test on `next start` :3100, not your :3000:
  - Dashboard, folders, recent, favorites, trash, settings, ⌘K
  - Create, rename, move and trash/restore a drawing and a folder
  - Draw, autosave, reload, and the change is still there
  - Image paste and thumbnail
  - PNG, SVG and JSON export and import
  - AI generation with a Gemini key, including pause, skip, replay and undo
  - Spec panel and the view toggle
  - Share link plus two browser windows showing live cursors (this has never worked, so it is a new pass, not a regression)
- Screenshots of the dashboard and a board before and after, at 1440 px, to confirm that the Tailwind `@source` change dropped no styles.

### Risks and mitigations
| Risk | Mitigation |
|---|---|
| Tailwind classes inside packages are no longer scanned, so styles go missing | `@source` directives plus the before/after screenshots |
| Turbopack does not resolve workspace packages | Turbopack auto-detects the root from `pnpm-lock.yaml`, plus `transpilePackages`. If that fails, set `turbopack.root` to the repo root (Next 16 docs, `turbopack.md` § Root directory). |
| Prisma migration history mismatch | The folder moves byte-for-byte; check with `prisma migrate status` against the dev DB |
| Your running `next dev` on :3000 breaks during the move | **You'll need to stop it and run `pnpm install && pnpm dev` from the root after the merge.** I won't touch your :3000 process. |
| Vercel deploy breaks until the Root Directory is changed | Called out in the PR, and done just before the merge |
| `pnpm-lock.yaml` churn | Versions stay pinned; one lockfile commit |

### Out of scope for Phase 1
- The §5 route restructure.
- The Outpost rename of UI copy, cookie and IndexedDB keys (ADR-008).
- Restoring the deleted tests.
- R2, auth, and deployment of realtime.

## Agent A
_Written by Agent A before Wave 1._

## Agent B
_Written by Agent B before Wave 1._

## Agent C

**Wave 1 — Accounts, storage, hosting.** Status: plan, waiting for review. Branch `agent/infra`.
**Done when** (§10): a board opened on a second device shows the same content and images; every migration is reversible; `pnpm db:seed` works.

### What exists, and what that means for the plan
- Every API call goes through `handler()` in `server/http.ts`, which reads the `sketchai_uid` cookie and upserts a `User`. Pages are client components that only talk to `/api/**`. So identity has **one choke point**: swapping it moves the whole app to accounts.
- The scene is saved over REST (`PUT /api/drawings/:id/scene`, optimistic `version`) into `Drawing.sceneData`. Hocuspocus has **no persistence** and is attached only to `SHARED` boards. So "same content on a second device" needs accounts plus shared blob storage, not realtime persistence. `CanvasState` (Yjs bytes) moves to Wave 2 together with `DocState`.
- Images are uploaded and read through the Next server (`PUT/GET /api/drawings/:id/files/:fileId`). Vercel caps a function request body at 4.5 MB, while `MAX_FILE_BYTES` is 25 MB, so big uploads already fail on Vercel. Signed direct uploads fix that.

### Decisions (recommendation first; ⚑ = the human decides)

| # | Question | Recommendation | Why / trade-off |
|---|---|---|---|
| C-1 ⚑ | Auth | **Better Auth**, stored in our Postgres via the Prisma adapter | Free and open source. Built-in plugins cover what we need: **organization** (orgs, members, roles, email invitations, active org on the session), **anonymous** (sessions for device users, with an `onLinkAccount` hook, which is the claim flow), **emailOTP**, **Google**, and **phoneNumber** (OTP with any SMS provider). Users live in our DB, so there are no webhooks to sync and we control data for minors (India's DPDP Act, Wave 4). Clerk is faster to start and polished, and its free tier is large (check current MAU and org limits). But user data sits outside our DB and needs a webhook sync, it has no anonymous users (our device flow stays custom), Indian SMS is a paid add-on, and we'd be locked in. Risk: Better Auth is younger, and the Prisma 7 adapter needs proving. Milestone C0 is a half-day spike before committing. |
| C-2 ⚑ | Sign-in methods in Wave 1 | **Google + email one-time code.** Phone OTP gets its schema fields now and goes live at launch (Wave 4). | Most students have Gmail. A one-time code needs no password. Indian SMS needs **TRAI DLT** registration (sender ID and templates; takes days to weeks) through MSG91 or similar, at about ₹0.15–0.25 per SMS. WhatsApp OTP is the other option for launch. |
| C-3 ⚑ | Postgres | **Neon**, in the region nearest India they offer (Singapore if Mumbai isn't listed). Vercel functions go in the same region. | Plain Postgres, a branch per Vercel preview (migrations get tested on every preview), scale to zero, and a free tier. Supabase has Mumbai, but we'd pay for its auth and storage and use neither. Use the pooled URL at runtime and the direct URL for migrations. |
| C-4 ⚑ | Realtime host | **Fly.io**, one machine in `bom` (Mumbai), always on | WebSockets are first-class and Mumbai is close to users. About $3–5/mo for a shared-cpu 512 MB machine. Railway is simpler but its nearest region is Singapore. Hocuspocus keeps rooms in memory, so we run one instance until the Redis extension (later). |
| C-5 | Files | **Cloudflare R2**, private bucket, presigned PUT/GET (S3 API, `@aws-sdk/client-s3` + presigner) | Free egress. The `BlobStore` interface moves to `packages/storage` with an `fs` driver (local dev and tests) and an `r2` driver, picked by `STORAGE_DRIVER`. |
| C-6 | Realtime auth | Short-lived **JWT minted by the web app** (`POST /api/realtime/token`, HS256, 10 min, `REALTIME_JWT_SECRET`) and checked in `onAuthenticate`. No cookies cross origins. | Session-based: the token is issued only after `getSession` plus a board access check. The provider refetches it on every reconnect. Viewers get `connection.readOnly`. The share link still works: the token endpoint accepts `shareToken`. |
| C-7 | Table naming | **Rename in place** (`Drawing`→`Board` etc.) with `ALTER TABLE … RENAME`, early (C2), with **updatable compatibility views** under the old names for the deploy window | Keeps the data and ids, so blob keys and URLs stay valid. Doing it before the new tables means Wave 2 foreign keys point at `Board` from day one. New tables + backfill would double the writes for no gain. |
| C-8 | Down-migrations | Hand-written `down.sql` next to every `migration.sql`, plus `pnpm db:down <name>` (runs it in one transaction and deletes the `_prisma_migrations` row). CI checks the round trip. | Prisma has no down-migrations. Prisma ignores extra files in a migration folder. |
| C-9 | Persisted-key rename (ADR-008) | Cookie (mine): `sketchai_uid` is **replaced** by the Better Auth session cookie (`cookiePrefix: "outpost"`). The legacy cookie is read once, upgraded and expired. IndexedDB (B's client code) is a request to B, below. | The cookie is server code and IndexedDB is client code. C lands first, so B can rename with a copy-then-delete migration. |
| C-10 | Workspace scoping | Organization → one default Workspace in Wave 1 (the table exists, the UI can add more later). Every user, anonymous ones too, gets a personal org ("My Workspace"). The active workspace is stored on the session. | Matches §3. The APIs keep their paths and scope to the active workspace. |

**A note on the "only packages/db touches Prisma" rule.** Better Auth needs the Prisma client passed in (`prismaAdapter(db)`). It lives in `apps/web/src/lib/auth/server.ts`; there are no hand-written Prisma queries outside `packages/db`. The Orchestrator should confirm this is fine.

### Wave 1 schema (diff from today)
- **User** + `email` (unique, not null; anonymous users get `anon-<id>@anon.outpost.invalid`), `emailVerified`, `image`, `updatedAt`, `isAnonymous` (default true), `phoneNumber?` (unique), `phoneNumberVerified`. Profile: `useCase?`, `field?`, `level?`, `language?`, `liteMode` (default false), `onboardedAt?`. `workspaceName` is dropped in C6 (moves to Organization/Workspace).
- **New (Better Auth):** `Session` (`token`, `expiresAt`, `ipAddress`, `userAgent`, `activeOrganizationId`, `activeWorkspaceId`, `claimUserId`), `Account` (provider, tokens), `Verification`.
- **New:** `Organization` (`name`, `slug` unique, `logo`, `plan` enum FREE|STUDENT|PRO|TEAM|EDUCATION, default FREE, `metadata`), `Member` (`organizationId`, `userId`, `role` text owner|admin|member|guest, unique per org+user), `Invitation` (`email`, `role`, `status`, `expiresAt`, `inviterId`), `Workspace` (`organizationId`, `name`, `isDefault`).
- **Board** (was Drawing): `ownerId`→`createdById`, + `workspaceId` (not null after C6), `mode` enum STUDY|TEACHING|RESEARCH|TEAM|TECH|BUSINESS|DESIGN|PERSONAL (nullable), `field?`, `language?`, `thumbnailAssetId?` (replaces `thumbnailKey` in C10). Keeps `sceneData`, `version`, `visibility`, `shareToken`, `deletedAt`.
- **Folder:** `ownerId`→`createdById`, + `workspaceId`, `coverAssetId?` (replaces `coverKey` in C10).
- **BoardMember** (was DrawingMember): + `userId?` (FK; linked when a verified email signs in), role enum + `COMMENTER`. `email` stays for pending invites.
- **BoardComment** (was DrawingComment): + `authorId?`. **BoardFile** (was DrawingFile): + `assetId` (the storage columns move to Asset in C10).
- **New `Asset`:** `workspaceId`, `boardId?`, `kind` BOARD_FILE|THUMBNAIL|COVER|AVATAR, `storageKey` unique, `mime`, `bytes`, `status` PENDING|READY, `createdById`, `createdAt`.
- **Activity:** `ownerId`→`actorId`, + `workspaceId`. The `DRAWING_*` enum values keep their names (renaming them would break old code during the deploy window; the DTO maps them).
- **Not in Wave 1** (later waves, on purpose): CanvasState, DocState, ElementLink, Thread/Comment, Decision, AgentRun, Usage, Version, Flashcard, Integration, TicketLink.

### Migration sequence (expand → switch → contract; the app works after every step)
Each step is one migration (with `down.sql`) plus the code that ships with it, in one PR-able commit. Before running on real data I rehearse on a `pg_dump` copy of the dev DB in a scratch database.

| Step | Migration | Up | Down | Code shipped with it |
|---|---|---|---|---|
| M1 | `rename_drawing_to_board` | Rename the tables, columns `ownerId`→`createdById`/`actorId`, indexes and constraints (so there's no drift). Create updatable views `"Drawing"`, `"DrawingFile"`, … with the old column aliases. | Reverse the renames, drop the views | Prisma models renamed; services move to `db.board`; `/api/boards/**` added as re-exports; `/api/drawings/**` stays |
| M2 | `auth_core` | Better Auth tables; User columns; backfill `email`/`isAnonymous=true` for existing device users | Drop the tables and columns | Better Auth wired; `getSession`; legacy-cookie upgrade |
| M3 | `orgs_workspaces` | Org, Member, Invitation, Workspace, enums; nullable `workspaceId` on Board, Folder, Activity; backfill one org + workspace per user, named from `workspaceName` | Drop the columns and tables (`ownerId` and `workspaceName` are still there) | Dual-write: new rows get `workspaceId` |
| — | (code only) | — | — | Reads switch to workspace scope plus an access module |
| M4 | `workspace_required` | `workspaceId` NOT NULL plus indexes; drop `User.workspaceName`; COMMENTER role; `BoardMember.userId`; Board `mode`/`field`/`language` | Re-add `workspaceName` (backfilled from Workspace); drop NOT NULL and the new columns; recreate the role enum without COMMENTER (remapping it to VIEWER) | Settings read and write `Workspace.name` |
| M5 | `assets` | `Asset`; `BoardFile.assetId`, `thumbnailAssetId`, `coverAssetId`; backfill one READY Asset per existing key (no blob moves) | Drop them | Signed uploads; GET redirects |
| M6 | `drop_legacy` | Drop `thumbnailKey`, `coverKey`, the BoardFile storage columns and the compatibility views | Re-add the columns, backfill from Asset, recreate the views | Asset-only reads |

CI proves each one (see Tests): apply all, then for each new migration in reverse: down → schema dump equals the pre-up dump → up again.

### Auth flow
- **Visitor:** the first API call with no session → `ensureSession()` creates an anonymous user (Better Auth anonymous plugin) and sets `outpost.session_token`. The personal org and default workspace are created on the first write (lazily, so bots that only read cost one row). If a valid `sketchai_uid` cookie for an existing user arrives instead, we create a session **for that user** (keeping all their boards), then expire the legacy cookie. This upgrade is invisible to the user.
- **Sign in:** Google or email code (code goes to the console in dev when there's no `RESEND_API_KEY`). The anonymous plugin's `onLinkAccount({ anonymousUser, newUser })` runs with `disableDeleteAnonymousUser: true`, and we record `anonymousUser.id` as a **claim hint** on the new session (`Session.claimUserId`). For an existing account this is the "claim your boards" hint; for a brand-new account we move automatically (they have nothing to merge into) and copy the onboarding profile across.
- **Claim:** `GET /api/claim` returns the counts and titles. `POST /api/claim { workspaceId }` moves the folders, boards, assets and activity into the target workspace in one transaction (same ids, so blob keys and links stay valid), then deletes the now-empty anonymous org and user. `DELETE /api/claim` dismisses it. A hint can only be created by holding the anonymous session or the HttpOnly legacy cookie, so you can't claim someone else's boards. A signed-in user on an old device that still has a `sketchai_uid` cookie gets the same hint.
- **Orgs:** Better Auth org endpoints (`/api/auth/organization/*`, called through `authClient` by B). An `afterCreateOrganization` hook creates the default Workspace. Invitations are sent by email (Resend) and only to an explicit address, never an "anyone can join" org. Roles: owner > admin > member > guest.
- **Board access** (`requireBoardAccess`): workspace member → role from the org role (owner/admin → OWNER, member → EDITOR, guest → only boards where they are a BoardMember) · BoardMember with a user or verified email → that role · `SHARED` + a valid `shareToken` → EDITOR (today's behaviour) · otherwise 403/404.

### Storage
- `packages/storage` exports `BlobStore` (today's 5 methods plus `head`, `signPut`, `signGet`) and `getBlobStore()` (`STORAGE_DRIVER=fs|r2`). The fs driver signs URLs with HMAC to a dev-only route, `/api/storage/local/[...key]` (404 in production).
- **Upload:** `POST /api/uploads` (purpose, target, mime, bytes, fileId) → access, mime and size checks → a PENDING `Asset` → `{ assetId, url, method: "PUT", headers, expiresAt }` (5 min, Content-Type and Content-Length signed). The browser PUTs straight to R2. Then `POST /api/uploads/:assetId/complete` → `head()` checks the size and type → READY → links the asset (BoardFile upsert / `thumbnailAssetId` / `coverAssetId`).
- **Download:** the existing `GET /api/drawings|boards/:id/files/:fileId` and `/thumbnail` keep their URLs. After the access check they return **302 to a signed GET** (`Cache-Control: private, max-age=300`). The client's `<img>` URLs don't change. The old proxied `PUT` routes stay for files under 4 MB until B switches.
- Keys: `boards/<boardId>/files/<fileId>`, `boards/<boardId>/thumb-<uuid>.png`, `folders/<id>/cover-<uuid>`; existing `drawings/…` keys stay valid. Deletion goes through Asset rows, not a prefix.
- R2 CORS policy (PUT and GET from the app origin, `*.vercel.app` previews and localhost:3000) lives in `packages/storage/r2-cors.json`. A one-off `pnpm --filter @outpost/storage copy:fs-to-r2` copies any existing local blobs.

### Realtime
- `onAuthenticate`: verify the JWT (`jose`) → `documentName` must be `board:<bid>` (`drawing:<bid>` accepted during the transition) → `readOnly` for VIEWER/COMMENTER → `context = { userId, role, name }`. No DB call is needed per connect; tokens expire in 10 min.
- `GET /health` via `onRequest`; origin allow-list (`REALTIME_ALLOWED_ORIGINS`); `Dockerfile` (Node 24, `tsx`) and `fly.toml` (`bom`, `auto_stop_machines = "off"`, `min_machines_running = 1`). `wss://rt.<domain>` with a Fly certificate.
- Deploy: `.github/workflows/deploy-realtime.yml` on pushes to `main` that touch `apps/realtime/**` or `packages/db/**` (`flyctl deploy --remote-only`, `FLY_API_TOKEN`).

### Env vars (all server-only unless `NEXT_PUBLIC_`; documented in `.env.example`)
| Var | Used by | Notes |
|---|---|---|
| `DATABASE_URL` / `DIRECT_DATABASE_URL` | web, realtime, db | pooled at runtime / direct for `migrate deploy` (`prisma.config.ts` prefers direct) |
| `BETTER_AUTH_SECRET`, `BETTER_AUTH_URL` | web | `openssl rand -base64 32`; the URL per environment (`trustedOrigins` allows Vercel previews) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | web | Google sign-in works on production and localhost only; previews use email codes (Google allows no wildcard redirects) |
| `RESEND_API_KEY`, `EMAIL_FROM` | web | Empty in dev → codes are logged |
| `STORAGE_DRIVER`, `STORAGE_DIR`, `STORAGE_SIGNING_SECRET` | web | `fs` locally; `r2` on Vercel |
| `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` | web | Bucket-scoped token |
| `REALTIME_JWT_SECRET` | web + realtime | The same value on both |
| `PORT`/`COLLAB_PORT`, `REALTIME_ALLOWED_ORIGINS` | realtime | |
| `NEXT_PUBLIC_COLLAB_WS_URL` | browser | `wss://rt.<domain>` |
| Later: `SMS_PROVIDER_KEY` (Wave 4) | web | |

### CI
- `ci.yml`: a `postgres:17` service container. `.env.test`-style `DATABASE_URL=…/outpost_test`, then `pnpm db:deploy`, then `pnpm check` and `pnpm test:int`.
- A new `migrations` job: (1) the round-trip script, (2) a drift check, `prisma migrate diff --from-migrations … --to-schema … --exit-code` with a shadow DB, (3) `db:seed` run twice (it must be idempotent).
- `deploy-realtime.yml` (above). Vercel keeps running `migrate deploy` in `vercel-build` (with Neon preview branches, previews migrate their own branch).

### Tests (restores STATUS debt #2 for the server)
- **Setup:** integration tests `*.int.test.ts` read the root `.env.test`. A global setup refuses any DB whose name doesn't end in `_test`, then runs `migrate reset --force`. `TRUNCATE … CASCADE` before each file. Files run serially (services use interactive transactions, so per-test rollback isn't possible). Blob store: the fs driver in a temp dir. Helpers in `packages/db/src/testing`: `createTestUser({ anonymous, orgRole })` → user, org, workspace and session cookie header. Route handlers are called directly with `new Request()`; `getSession(headers)` takes headers, so no Next runtime is needed.
- **Covered:** board and folder CRUD, save conflicts, trash and restore of subtrees, duplicate with assets; the access matrix (org role × visibility × share token × BoardMember); legacy-cookie upgrade; claim (moves everything, idempotent, can't claim someone else's); uploads (mime and size limits, `complete` with a size mismatch → 400, signed URLs expire); realtime `authenticate()` (valid, expired, wrong doc, viewer is read-only); migration round trip; seed.
- **Done-when check:** a Playwright spec with two browser contexts signed into the same account (email code read from the test mailer) → draw and paste an image in A → open in B → assert the elements and that the image loads. Proposed home: `apps/web/e2e/platform/` (needs an ownership OK, see Requests).

### File-by-file
- `packages/db`: `prisma/schema.prisma`; 6 migrations, each with `down.sql`; `prisma/seed.ts` (idempotent with fixed ids: a demo account `demo@outpost.local`, an org "Demo Team" with 2 members, 3 boards across fields — Krebs cycle, bakery SWOT, URL shortener — plus one image, and one anonymous device user with 2 boards to try the claim flow); `prisma.config.ts` (seed, direct URL); `scripts/{db-down,migration-roundtrip}.ts`; `src/repos/{users,orgs,workspaces,access,claim,assets,profile}.ts`; `src/testing/*`; `package.json` scripts.
- `packages/storage` (new): `src/{index,types,fs-store,r2-store,keys,signing}.ts`, `r2-cors.json`, `scripts/copy-fs-to-r2.ts`, tests.
- `apps/web/src/lib/auth/`: `server.ts` (betterAuth config and hooks), `session.ts` (helpers), `legacy-cookie.ts`, `client.ts` (`authClient` for B), `realtime-token.ts`.
- `apps/web/src/app/api/`: `auth/[...all]`, `me`, `me/profile`, `claim`, `workspaces`, `workspaces/active`, `uploads`, `uploads/[assetId]/complete`, `realtime/token`, `storage/local/[...key]`, `boards/**` (re-exports of `drawings/**`), plus edits to `drawings/**/files`, `thumbnail` and `folders/[id]/cover`.
- `apps/web/src/server/`: `http.ts` (the `handler` provides `session` and keeps `userId`), `services/*` (workspace scope, `access.ts`, `claim.ts`, `assets.ts`), `storage/blob-store.ts` → re-exports `@outpost/storage`.
- `apps/realtime/`: `src/{server,auth}.ts`, `Dockerfile`, `fly.toml`, tests. `.github/workflows/{ci,deploy-realtime}.yml`. `.env.example` (see Requests).

### Milestones (in order; each one ends green)
0. **Spike** (half a day): Better Auth with Prisma 7, Next 16 route handlers and the anonymous and org plugins, in a scratch branch. If it fails → come back with Clerk.
1. Test infra, CI Postgres, `db:down`, round-trip job, seed skeleton.
2. M1 rename to Board, plus `/api/boards` aliases.
3. M2 auth core, sessions, legacy-cookie upgrade, `/api/me`, profile.
4. M3 orgs and workspaces, dual-write; the org hook; invitations.
5. Scoped reads and the access module, with the access-matrix tests.
6. M4 contract step. 7. Claim API. 8. `packages/storage`, M5 assets, signed uploads, redirects.
9. Realtime JWT, token endpoint, Fly deploy. 10. M6 `drop_legacy`, final seed, the second-device e2e, the env runbook.

PRs: (1–7) accounts, (8) storage, (9–10) realtime and cleanup. Each one is rebased on `main` and passes `pnpm check` plus the integration tests.

### Risks
| Risk | Mitigation |
|---|---|
| Better Auth with Prisma 7 / Next 16 hits a gap | Spike first; Clerk as the fallback |
| Bots create many anonymous users and orgs | The org is created lazily on first write; cleanup of anonymous users with no boards older than 30 days (cron in Wave 4); rate limits in Wave 4 |
| The rename breaks old code during the deploy window | Compatibility views until M6; enum values unchanged |
| Backfill on the human's real dev data | Rehearse on a `pg_dump` copy; `down.sql` tested in CI |
| One Hocuspocus instance | Fine for Wave 1; Redis extension when we scale |
| REST `sceneData` and Yjs are two sources | Unchanged from today; Wave 2 CanvasState makes Yjs authoritative |
| Shared family phones (India) leak local caches | B namespaces the IndexedDB cache per user and clears it on sign-out (request below) |
| Signed URLs leak | Short expiry (5 min), private bucket, access checked before every signature |

### Human must do (⚑ = before milestone 3)
1. ⚑ Decide C-1…C-4 (or reply "go with recommendations"), and the **production domain**.
2. ⚑ **Google Cloud:** an OAuth client (Web); redirect URIs `https://<domain>/api/auth/callback/google` and `http://localhost:3000/api/auth/callback/google`; the consent screen (scopes: email, profile).
3. ⚑ **Resend:** an account, verify the sending domain (SPF/DKIM DNS records), an API key, and the `EMAIL_FROM` address.
4. **Neon:** a project in the chosen region; enable the Vercel integration (preview branches); the pooled and direct URLs go into Vercel env. Set the Vercel function region to match.
5. **Cloudflare R2:** enable it (needs a card); buckets `outpost-prod` and `outpost-preview`; a bucket-scoped Object Read & Write API token; apply the `r2-cors.json` we provide.
6. **Fly.io:** an account and card; `fly apps create outpost-realtime`; a certificate for `rt.<domain>` plus a DNS CNAME; a deploy token → GitHub secret `FLY_API_TOKEN`; `fly secrets set DATABASE_URL REALTIME_JWT_SECRET REALTIME_ALLOWED_ORIGINS`.
7. **Vercel env** (Production and Preview): every var in the table above. Generate `BETTER_AUTH_SECRET`, `REALTIME_JWT_SECRET` and `STORAGE_SIGNING_SECRET` with `openssl rand -base64 32`.
8. **Local:** make sure the `ihatedraw_test` database (from `.env.test`) exists. Restart `next dev` on :3000 after each schema merge.
9. Later (Wave 4): SMS/WhatsApp OTP provider and DLT registration, if phone sign-in is wanted.
