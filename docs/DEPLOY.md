# Deploying Outpost (Agent C runbook)

Wave 1 runs without accounts (ADR-019). Three hosted pieces: **Neon** (Postgres), **Cloudflare R2** (files), **Fly.io** (realtime). The web app stays on Vercel (Root Directory `apps/web`). Nothing below has been created yet. These are the steps for the human.

## 1. Neon (Postgres)
1. Create a project in the region nearest India (Singapore unless Mumbai is offered). Set Vercel's function region to match (Project → Settings → Functions).
2. Install the Neon integration in Vercel so each preview deployment gets its own database branch.
3. Vercel env: `DATABASE_URL` = the **pooled** URL, `DIRECT_DATABASE_URL` = the **direct** URL. `vercel-build` runs `prisma migrate deploy` with the direct URL.

## 2. Cloudflare R2 (files)
1. Enable R2 (it needs a card), then create the buckets `outpost-prod` and `outpost-preview`. Keep them private, with no public access.
2. Create an API token with **Object Read & Write**, scoped to those buckets. Note the account id, access key id and secret.
3. Apply CORS to both buckets from `packages/storage/r2-cors.json` (edit the origins to the real app URL), for example: `wrangler r2 bucket cors put outpost-prod --file packages/storage/r2-cors.json`.
4. Vercel env: `STORAGE_DRIVER=r2`, `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET` (Production: `outpost-prod`; Preview: `outpost-preview`).
5. Existing local blobs (optional): `STORAGE_DIR=… R2_…=… pnpm --filter @outpost/storage copy:fs-to-r2 --dry-run`, then run it again without `--dry-run`.

## 3. Fly.io (realtime)
1. `fly apps create outpost-realtime` (the region is set in `apps/realtime/fly.toml`: `bom`).
2. `fly secrets set -a outpost-realtime DATABASE_URL=<pooled url> REALTIME_JWT_SECRET=<same as Vercel> REALTIME_ALLOWED_ORIGINS=https://<app>.vercel.app,*.vercel.app`
3. `fly tokens create deploy -a outpost-realtime` → GitHub repository secret `FLY_API_TOKEN`. `.github/workflows/deploy-realtime.yml` then deploys on pushes to `main`. Manual deploy from the repo root: `fly deploy --config apps/realtime/fly.toml --dockerfile apps/realtime/Dockerfile .`
4. Check: `curl https://outpost-realtime.fly.dev/health` → `{"ok":true}`.

## 4. Vercel env (Production and Preview)
| Var | Value |
|---|---|
| `DATABASE_URL`, `DIRECT_DATABASE_URL` | from Neon |
| `COOKIE_SECRET`, `REALTIME_JWT_SECRET` | `openssl rand -base64 32`, a separate value for each |
| `STORAGE_DRIVER`, `R2_*` | from R2 (above) |
| `NEXT_PUBLIC_COLLAB_WS_URL` | `wss://outpost-realtime.fly.dev` |

`STORAGE_SIGNING_SECRET` is needed only if production ever runs the fs driver (it shouldn't).

## 5. Migrating a database
- Forward: `pnpm db:deploy` (Vercel does this on every build).
- Back one step: `pnpm --filter @outpost/db db:down <migration_name> --yes`. This runs that migration's `down.sql` in a transaction and forgets it. Only the latest applied migration can be rolled back. For a database that isn't `*_test`/`*_e2e`, `--yes` is required.
- `20261205130000_drop_legacy_blob_columns` is the contract step for `…_assets`. Ship it in a later deploy than the code that reads `Asset`, or accept a short window where the previous deployment can't load images.
