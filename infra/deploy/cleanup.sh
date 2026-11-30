#!/usr/bin/env bash
set -Eeuo pipefail
site=${UTAS_DEPLOY_ROOT:-/var/www/utas-studio/prod}
repository=ghcr.io/donnyrz/utas-studio
keep=''
for marker in active-image rollback-image; do
  if [[ -f "$site/$marker" ]]; then
    tag=$(cat "$site/$marker")
    [[ "$tag" =~ ^ghcr.io/donnyrz/utas-studio:prod-sha-[a-f0-9]{40}-[0-9]+-[0-9]+$ ]] || exit 65
    keep+=$'\n'"$tag"
  fi
done
containers=$(docker ps -aq)
protected=''; [[ -z "$containers" ]] || protected=$(docker inspect --format '{{.Image}}' $containers)
while read -r tag; do
  [[ "$tag" =~ ^ghcr.io/donnyrz/utas-studio:prod-sha-[a-f0-9]{40}-[0-9]+-[0-9]+$ ]] || continue
  [[ $'\n'"$keep"$'\n' != *$'\n'"$tag"$'\n'* ]] || continue
  image_id=$(docker image inspect "$tag" --format '{{.Id}}') || continue
  [[ $'\n'"$protected"$'\n' != *$'\n'"$image_id"$'\n'* ]] || continue
  [[ $(docker image inspect "$tag" --format '{{index .Config.Labels "org.opencontainers.image.source"}}') == https://github.com/DonnyRZ/utas-studio ]] || continue
  docker image rm "$tag" || echo 'Image still in use; retained.' >&2
done < <(docker image ls --filter "reference=$repository:prod-sha-*" --format '{{.Repository}}:{{.Tag}}')
