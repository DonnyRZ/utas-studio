#!/usr/bin/env bash
set -Eeuo pipefail
image=${1:?Image required}
revision=${2:?Revision required}
web="utas-smoke-web-$GITHUB_RUN_ID"; worker="utas-smoke-worker-$GITHUB_RUN_ID"
cleanup() { docker rm -f "$web" "$worker" >/dev/null 2>&1 || true; }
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
node --input-type=module <<'JS'
const base='http://127.0.0.1:17832/api';
const response=await fetch(base+'/batches',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({topic:'Uji image produksi',versionId:0,profiles:['Ceplas-ceplos']})});
if(!response.ok)throw Error('Demo job could not be queued');
const queued=await response.json(); let done=false;
for(let i=0;i<100;i++){const job=await (await fetch(base+'/jobs/'+queued.id)).json();if(job.status==='failed')throw Error('Demo worker job failed');if(job.status==='done'){done=true;break;}await new Promise(r=>setTimeout(r,300));}
if(!done)throw Error('Demo worker job timed out');
const batch=await (await fetch(base+'/batches/'+queued.batchId)).json();
if(batch.drafts?.length!==25)throw Error('Demo worker did not persist 25 drafts');
console.log('Container smoke passed: web + database + queued worker + 25 demo drafts; no OpenAI request.');
JS
