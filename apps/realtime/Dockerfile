# SketchDoc realtime (Hocuspocus) for Fly.io. Build from the repo root:
#   fly deploy --config apps/realtime/fly.toml --dockerfile apps/realtime/Dockerfile .
FROM node:24-slim
WORKDIR /app
RUN corepack enable
COPY . .
RUN pnpm install --frozen-lockfile --filter "@sketchdoc/realtime..." \
 && pnpm --filter @sketchdoc/db db:generate
ENV NODE_ENV=production PORT=8080
EXPOSE 8080
CMD ["pnpm", "--filter", "@sketchdoc/realtime", "start"]
