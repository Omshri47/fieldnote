# Fieldnote — Precision Agriculture Weed Detection Platform
# Production multi-stage Dockerfile (Node 22 + Sharp + TypeScript runtime)

FROM node:22-slim AS base
WORKDIR /app

# Install minimal runtime libraries required by sharp / libvips
RUN apt-get update && apt-get install -y --no-install-recommends \
    ca-certificates \
    curl \
    && rm -rf /var/lib/apt/lists/*

COPY package.json ./
RUN npm install --omit=dev

COPY . .

# Persistent storage directory for scan history, GPS pins, and annotated images
RUN mkdir -p /app/data/images /app/models

ENV NODE_ENV=production
ENV PORT=3000

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD sh -c 'curl -fsS "http://localhost:${PORT:-3000}/" || exit 1'

CMD ["node", "server.ts"]
