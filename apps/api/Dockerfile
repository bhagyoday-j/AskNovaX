FROM node:22-bookworm-slim

ENV NODE_ENV=production
WORKDIR /app

# Install only the API and database workspace dependencies.
COPY package.json package-lock.json ./
COPY apps/api/package.json apps/api/package.json
COPY apps/dashboard/package.json apps/dashboard/package.json
COPY packages/database/package.json packages/database/package.json
RUN npm ci --omit=dev --workspace @asknovax/api --workspace @asknovax/database

COPY apps/api ./apps/api
COPY apps/widget ./apps/widget
COPY apps/test-site ./apps/test-site
COPY packages/database ./packages/database

# Local embedding model cache (mount a volume in production).
RUN mkdir -p /app/.cache/transformers

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3000/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "apps/api/src/server.js"]
