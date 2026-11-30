FROM node:24-bookworm-slim AS build
RUN apt-get update && apt-get install -y --no-install-recommends openssl ca-certificates && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare pnpm@10.11.0 --activate
WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY apps/server/package.json apps/server/package.json
COPY apps/realtime/package.json apps/realtime/package.json
# The build worker imports @qchat/miniapp-compiler, which imports the contracts
# and the view runtime. Their manifests must exist before `pnpm install`, or the
# workspace links are never created and `worker` dies with MODULE_NOT_FOUND.
COPY packages/miniapp-compiler/package.json packages/miniapp-compiler/package.json
COPY packages/miniapp-contracts/package.json packages/miniapp-contracts/package.json
COPY packages/miniapp-view-runtime/package.json packages/miniapp-view-runtime/package.json
RUN pnpm install --frozen-lockfile
COPY . .
# The Firebase service account is copied from the host checkout when it exists.
# COPY makes it root-owned while the app runs as `node`, so hand it over.
RUN if [ -d apps/server/secrets ]; then chown -R node:node apps/server/secrets; fi
ARG BUILD_NODE_OPTIONS=--max-old-space-size=1536
RUN pnpm db:generate && NODE_OPTIONS="$BUILD_NODE_OPTIONS" pnpm build
ENV NODE_ENV=production
USER node
EXPOSE 3000 3001
CMD ["pnpm","--filter","@qchat/server","start"]
