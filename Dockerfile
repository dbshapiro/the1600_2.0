# The 1600 — app image. Built and run by docker-compose.yml (see README.md).
FROM node:24-bookworm-slim

WORKDIR /app
# Quiet start-up logs: no Next.js telemetry, no "update available" banners.
ENV NEXT_TELEMETRY_DISABLED=1 \
    PRISMA_HIDE_UPDATE_MESSAGE=1

# Install dependencies first so Docker can cache this layer between builds.
# `npm ci` runs our postinstall (`prisma generate`), which needs the schema.
# Prisma's config wants a DATABASE_URL even though nothing connects at build time.
COPY package.json package-lock.json prisma.config.ts ./
COPY prisma ./prisma
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npm ci

COPY . .
RUN DATABASE_URL=postgresql://build:build@localhost:5432/build npm run build

ENV NODE_ENV=production \
    PORT=3000 \
    UPLOAD_DIR=/data/uploads
EXPOSE 3000
RUN chmod +x docker/entrypoint.sh
ENTRYPOINT ["docker/entrypoint.sh"]
