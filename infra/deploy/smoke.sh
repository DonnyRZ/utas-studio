#!/usr/bin/env bash
set -Eeuo pipefail
image=${1:?Image required}
revision=${2:?Revision required}
web="utas-smoke-web-$GITHUB_RUN_ID"; worker="utas-smoke-worker-$GITHUB_RUN_ID"
cleanup() {
  code=$?
  if (( code != 0 )); then
    docker inspect utas-prod-gateway --format '{{json .State}}' 2>/dev/null || true
    docker logs --tail 25 utas-prod-gateway 2>/dev/null || true
  fi
  docker rm -f "$web" "$worker" utas-prod-gateway >/dev/null 2>&1 || true
}
trap cleanup EXIT
common=(--network host --read-only --tmpfs /tmp:rw,noexec,nosuid,size=64m --env-file "${SMOKE_RUNTIME_ENV:?Private smoke runtime configuration required}" --env UTAS_MODE=demo --env OPENAI_API_KEY= --cap-drop ALL --security-opt no-new-privileges)
docker run --rm --network host --read-only --tmpfs /tmp:rw,noexec,nosuid,size=32m \
  --env-file "${SMOKE_MIGRATE_ENV:?Private smoke migration configuration required}" "$image" node ops/migrate.mjs
docker run -d --name "$web" "${common[@]}" --env HOSTNAME=127.0.0.1 --env PORT=17832 --env "APP_REVISION=$revision" "$image" >/dev/null
docker run -d --name "$worker" "${common[@]}" "$image" node ops/worker.mjs >/dev/null
ready=false
for attempt in {1..45}; do
  if curl -fsS --max-time 2 http://127.0.0.1:17832/api/health >/dev/null; then ready=true; break; fi
  sleep 1
done
$ready || { echo 'Web did not become ready.' >&2; exit 1; }
python3 infra/deploy/probe.py http://127.0.0.1:17832 "$revision"
docker exec "$worker" node ops/worker-health.mjs
scratch=$(mktemp -d "$RUNNER_TEMP/utas-gateway-smoke.XXXXXX")
ops=$(pwd)/infra/deploy
export GATEWAY_DIR="$scratch/gateway" GATEWAY_PORT=17831 BLUE_PORT=17832 GREEN_PORT=17833 DEPLOY_UID=$(id -u) DEPLOY_GID=$(id -g)
source infra/deploy/gateway.sh
prepare_gateway
mkdir -p "$scratch/https" "$scratch/https-state/data" "$scratch/https-state/config"
cp infra/deploy/https.Caddyfile "$scratch/https/Caddyfile"
HTTPS_CONFIG_DIR="$scratch/https" HTTPS_DATA_DIR="$scratch/https-state" \
  docker compose -p utas-https-validation -f infra/deploy/https.compose.yaml run --rm --no-deps \
    https caddy validate --config /etc/caddy/Caddyfile --adapter caddyfile
docker cp "$web:/app/.next/static/." "$GATEWAY_DIR/assets/_next/static/"
set_route blue
docker compose -p utas-gateway-smoke -f infra/deploy/gateway.compose.yaml up -d --no-build
wait_gateway
python3 infra/deploy/probe.py http://127.0.0.1:17831 "$revision"
node --input-type=module <<'JS'
const base='http://127.0.0.1:17831/api';
const response=await fetch(base+'/batches',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({topic:'Uji image produksi',versionId:0,profiles:['Ceplas-ceplos']})});
if(!response.ok)throw Error('Demo job could not be queued');
const queued=await response.json(); let done=false;
for(let i=0;i<100;i++){const job=await (await fetch(base+'/jobs/'+queued.id)).json();if(job.status==='failed')throw Error('Demo worker job failed');if(job.status==='done'){done=true;break;}await new Promise(r=>setTimeout(r,300));}
if(!done)throw Error('Demo worker job timed out');
const batch=await (await fetch(base+'/batches/'+queued.batchId)).json();
if(batch.drafts?.length!==25)throw Error('Demo worker did not persist 25 drafts');
console.log('Container smoke passed: real gateway + static assets + web + database + queued worker + 25 demo drafts; no OpenAI request.');
JS
