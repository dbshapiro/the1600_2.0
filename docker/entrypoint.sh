#!/bin/sh
# Container start-up: prepare storage, update the database, then start the site.
set -e

mkdir -p "$UPLOAD_DIR" /data

# A random secret signs login cookies. If none is configured, make one once and
# keep it in the data volume so logins survive restarts.
if [ -z "$SESSION_SECRET" ]; then
  if [ ! -s /data/session-secret ]; then
    node -e "process.stdout.write(require('crypto').randomBytes(32).toString('base64url'))" > /data/session-secret
  fi
  SESSION_SECRET="$(cat /data/session-secret)"
  export SESSION_SECRET
fi

echo "Applying database migrations…"
node_modules/.bin/prisma migrate deploy

echo "Seeding defaults (admin account, built-in fields, starter categories)…"
npm run --silent db:seed

echo "Starting The 1600 on port ${PORT:-3000}"
exec node_modules/.bin/next start -p "${PORT:-3000}" -H 0.0.0.0
