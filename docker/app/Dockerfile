# The app: Next.js (standalone) plus pinned claude and codex CLIs. No Docker socket.
FROM node:22-bookworm-slim AS base
WORKDIR /app
RUN corepack enable

FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
RUN pnpm install --frozen-lockfile

FROM base AS builder
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NODE_ENV=production NEXT_TELEMETRY_DISABLED=1
RUN pnpm run build

FROM node:22-bookworm-slim AS runtime
ARG CLAUDE_CODE_VERSION=2.1.310
ARG CODEX_VERSION=0.139.0
RUN apt-get update \
  && apt-get install -y --no-install-recommends ca-certificates \
  && rm -rf /var/lib/apt/lists/* \
  && npm install -g --no-fund --no-audit \
    "@anthropic-ai/claude-code@${CLAUDE_CODE_VERSION}" "@openai/codex@${CODEX_VERSION}" \
  && npm cache clean --force \
  && claude --version && codex --version

WORKDIR /app
ENV NODE_ENV=production \
    NEXT_TELEMETRY_DISABLED=1 \
    PORT=3000 \
    HOSTNAME=0.0.0.0 \
    HOME=/home/fde \
    CLAUDE_CONFIG_DIR=/home/fde/.claude \
    CODEX_HOME=/home/fde/.codex \
    FDE_SIM_DATA_DIR=/app/data \
    FDE_SIM_SCENARIOS_DIR=/app/scenarios \
    DISABLE_AUTOUPDATER=1

COPY --from=builder /app/.next/standalone ./
COPY --from=builder /app/.next/static ./.next/static
COPY --from=builder /app/public ./public
COPY docker/app/runtime-uid.ts docker/app/detect-uid.ts /opt/fde-sim/
COPY --chmod=755 docker/app/entrypoint.sh /usr/local/bin/fde-sim-entrypoint
COPY --chmod=755 docker/app/fde-sim-login /usr/local/bin/fde-sim-login

EXPOSE 3000
ENTRYPOINT ["fde-sim-entrypoint"]
