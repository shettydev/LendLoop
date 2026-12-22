#!/bin/sh
# Loads credentials and workflows into n8n. The repository is the source of truth:
# edits made in the n8n editor are overwritten on the next `docker compose up`.
set -eu

work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
umask 077

node > "$work/credentials.json" <<'JS'
const env = process.env;
console.log(JSON.stringify([
  { id: "lendloopWebhook", name: "LendLoop: verify Convex webhooks", type: "crypto", data: { hmacSecret: env.N8N_WEBHOOK_SECRET } },
  { id: "lendloopCallback", name: "LendLoop: sign calls to Convex", type: "crypto", data: { hmacSecret: env.N8N_CALLBACK_SECRET } },
  { id: "lendloopMail", name: "LendLoop: mail", type: "smtp", data: { host: "mailpit", port: 1025, secure: false, disableStartTls: true } },
]));
JS
n8n import:credentials --input="$work/credentials.json"

mkdir "$work/workflows"
for file in /lendloop/workflows/*.json; do
  sed -e "s|http://host.docker.internal:3211|$CONVEX_SITE_URL|g" \
      -e "s|ops@lendloop.test|$ALERT_EMAIL|g" "$file" > "$work/workflows/$(basename "$file")"
done
n8n import:workflow --separate --input="$work/workflows"

# Sub-workflows first: n8n refuses to publish a workflow that calls an unpublished one.
for id in lendloopErrorAlert lendloopConvexApi lendloopDeliver lendloopRequest lendloopOverdue; do
  n8n publish:workflow --id="$id"
done
