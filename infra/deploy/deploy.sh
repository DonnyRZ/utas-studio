#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
ops=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
source "$ops/config.sh"
[[ "$APP_IMAGE" =~ ^ghcr.io/donnyrz/utas-studio:prod-sha-([a-f0-9]{40})-[0-9]+-[0-9]+$ ]] || exit 64
[[ "${BASH_REMATCH[1]}" == "$RELEASE_SHA" && "$RELEASE_SHA" =~ ^[a-f0-9]{40}$ ]] || exit 64
[[ "$EXPECTED_IMAGE_ID" =~ ^sha256:[a-f0-9]{64}$ ]] || exit 64
[[ $(docker image inspect "$APP_IMAGE" --format '{{.Id}}') == "$EXPECTED_IMAGE_ID" ]] || exit 65
[[ $(docker image inspect "$APP_IMAGE" --format '{{index .Config.Labels "org.opencontainers.image.revision"}}') == "$RELEASE_SHA" ]] || exit 65
[[ $(docker image inspect "$APP_IMAGE" --format '{{index .Config.Labels "org.opencontainers.image.source"}}') == https://github.com/DonnyRZ/utas-studio ]] || exit 65
[[ $(docker image inspect "$APP_IMAGE" --format '{{index .Config.Labels "io.utas-studio.queue-protocol"}}') == 2 ]] || {
  echo 'Image queue protocol is incompatible. A pre-style rollback requires planned maintenance; active release left unchanged.' >&2
  exit 78
}
exec 9>"$site/deploy.lock"; flock -n 9 || exit 75
scratch=$(mktemp -d "$site/.deploy.XXXXXX")
export APP_IMAGE RELEASE_SHA GATEWAY_DIR="$site/gateway" DEPLOY_UID=$(id -u) DEPLOY_GID=$(id -g)
source "$ops/gateway.sh"
old=''; slot=blue; switched=false; committed=false; started=false; old_worker_stopped=false
markers=(active-image active-commit active-slot rollback-image rollback-commit)
for marker in "${markers[@]}"; do
  [[ ! -f "$site/$marker" ]] || cp "$site/$marker" "$scratch/$marker"
done
if [[ -f "$site/active-slot" ]]; then
  old=$(cat "$site/active-slot"); [[ "$old" =~ ^(blue|green)$ ]] || exit 65
  [[ "$old" != blue ]] || slot=green
fi
export APP_PORT=$(port_for "$slot")
compose=(docker compose --env-file "$COMPOSE_ENV_FILE" -p "utas-prod-$slot" -f "$ops/compose.yaml")
finish() {
  code=$?; trap - EXIT
  if (( code != 0 )) && ! $committed; then
    safe=true
    if $switched; then
      if [[ -n "$old" ]]; then set_route "$old" || { echo 'Route restoration failed; preserve both slots.' >&2; started=false; safe=false; }
      else rm -f "$GATEWAY_DIR/current"; fi
    fi
    if $safe; then
      for marker in "${markers[@]}"; do
        if [[ -f "$scratch/$marker" ]]; then mv -f "$scratch/$marker" "$site/$marker"
        else rm -f -- "$site/$marker"; fi
        rm -f -- "$site/$marker.next"
      done
    fi
    if $started; then
      if "${compose[@]}" stop --timeout 330 >/dev/null; then
        # A briefly exposed candidate may have accepted work that the previous
        # worker cannot understand. Settle both application and broker records
        # before that worker can consume the shared queue again.
        if ! docker run --rm --network host --read-only --tmpfs /tmp:rw,noexec,nosuid,size=32m \
          --cap-drop ALL --security-opt no-new-privileges --env-file "$RUNTIME_ENV_FILE" \
          "$APP_IMAGE" node ops/cancel-rollback.mjs; then
          echo 'Rollback jobs could not be settled; previous worker remains stopped.' >&2
          safe=false
        fi
        if $safe; then "${compose[@]}" rm -f >/dev/null || true; fi
      else
        echo 'Candidate did not stop safely; previous worker remains stopped.' >&2
        safe=false
      fi
    fi
    if $old_worker_stopped && $safe; then
      docker compose --env-file "$COMPOSE_ENV_FILE" -p "utas-prod-$old" -f "$ops/compose.yaml" start worker \
        || echo 'Previous worker could not restart; manual recovery required.' >&2
    fi
  fi
  rm -rf -- "$scratch"
  bash "$ops/cleanup.sh" || echo 'Scoped image cleanup deferred.' >&2
  if $committed; then python3 "$ops/assets.py" cleanup "$site" || echo 'Asset cleanup deferred safely.' >&2; fi
  exit "$code"
}
trap finish EXIT
trap 'exit 130' INT
trap 'exit 143' TERM
# An occupied spare slot may contain a still-running job. Never recreate it automatically.
[[ -z $(docker ps -q --filter "label=com.docker.compose.project=utas-prod-$slot") ]] || { echo 'Spare slot is busy.' >&2; exit 75; }
if [[ -n "$old" ]]; then python3 "$ops/probe.py" "http://127.0.0.1:$GATEWAY_PORT" "$(cat "$site/active-commit")"; fi
mkdir -p "$site/infrastructure"
database_compose="$site/infrastructure/database.compose.yaml"
if [[ -f "$database_compose" ]]; then
  cmp -s "$ops/database.compose.yaml" "$database_compose" || { echo 'Database config changed; planned maintenance required.' >&2; exit 78; }
else install -m 600 "$ops/database.compose.yaml" "$database_compose"; fi
docker compose --env-file "$COMPOSE_ENV_FILE" -p utas-prod-database -f "$database_compose" up -d --no-build --wait --wait-timeout 120
python3 "$ops/bootstrap-db.py" "$RUNTIME_ENV_FILE" "$MIGRATE_ENV_FILE"
mkdir -p "$site/backups"
backup="$site/backups/$(date -u +%Y%m%dT%H%M%SZ)-$RELEASE_SHA.dump"
docker exec utas-prod-postgres pg_dump -U utas_admin -d utas_studio --format=custom > "$backup.tmp"
docker exec -i utas-prod-postgres pg_restore --list < "$backup.tmp" >/dev/null
mv "$backup.tmp" "$backup"
# Consumers share one pg-boss queue. Never let the previous worker claim jobs
# accepted by the new application. Keep the previous web serving while its
# worker finishes current work; failures below restore that same worker.
if [[ -n "$old" ]]; then
  old_worker_stopped=true
  docker compose --env-file "$COMPOSE_ENV_FILE" -p "utas-prod-$old" -f "$ops/compose.yaml" stop --timeout 330 worker
fi
# Migration failures retain the active release and its database backup. Never auto-restore a live DB.
docker run --rm --network host --read-only --tmpfs /tmp:rw,noexec,nosuid,size=32m \
  --cap-drop ALL --security-opt no-new-privileges --env-file "$MIGRATE_ENV_FILE" \
  --env 'PGOPTIONS=-c lock_timeout=5000 -c statement_timeout=120000' "$APP_IMAGE" node ops/migrate.mjs
prepare_gateway
started=true
"${compose[@]}" up -d --no-build --wait --wait-timeout 120
python3 "$ops/probe.py" "http://127.0.0.1:$APP_PORT" "$RELEASE_SHA"
web=$("${compose[@]}" ps -q web)
mkdir -p "$scratch/static"
docker cp "$web:/app/.next/static/." "$scratch/static/"
python3 "$ops/assets.py" record "$site" "$RELEASE_SHA" "$scratch/static"
switched=true; set_route "$slot"
docker compose --env-file "$COMPOSE_ENV_FILE" -p utas-prod-gateway -f "$ops/gateway.compose.yaml" up -d --no-build
wait_gateway
python3 "$ops/probe.py" "http://127.0.0.1:$GATEWAY_PORT" "$RELEASE_SHA"
if [[ -n ${PUBLIC_APP_URL:-} ]]; then python3 "$ops/probe.py" "$PUBLIC_APP_URL" "$RELEASE_SHA"; fi
if [[ -f "$site/active-image" ]]; then
  cp "$site/active-image" "$site/rollback-image"; cp "$site/active-commit" "$site/rollback-commit"
fi
printf '%s\n' "$APP_IMAGE" > "$site/active-image.next"; mv "$site/active-image.next" "$site/active-image"
printf '%s\n' "$RELEASE_SHA" > "$site/active-commit.next"; mv "$site/active-commit.next" "$site/active-commit"
printf '%s\n' "$slot" > "$site/active-slot.next"; mv "$site/active-slot.next" "$site/active-slot"
committed=true
if [[ -n "$old" ]]; then
  docker compose --env-file "$COMPOSE_ENV_FILE" -p "utas-prod-$old" -f "$ops/compose.yaml" stop --timeout 330
  docker compose --env-file "$COMPOSE_ENV_FILE" -p "utas-prod-$old" -f "$ops/compose.yaml" rm -f
fi
echo "Production ready: revision=$RELEASE_SHA slot=$slot (domain routing is optional and separately configured)."
