#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
[[ "$GITHUB_REPOSITORY" == DonnyRZ/utas-studio && "$GITHUB_REF" == refs/heads/main && "$GITHUB_EVENT_NAME" == push ]] || exit 64
[[ "$RELEASE_SHA" =~ ^[a-f0-9]{40}$ && "$RELEASE_SHA" == "$GITHUB_SHA" ]] || exit 64
[[ "$APP_IMAGE" =~ ^ghcr.io/donnyrz/utas-studio:prod-sha-[a-f0-9]{40}-[0-9]+-[0-9]+$ ]] || exit 64
[[ "$EXPECTED_IMAGE_ID" =~ ^sha256:[a-f0-9]{64}$ ]] || exit 64
[[ $(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq '.object.sha') == "$RELEASE_SHA" ]] || exit 65
scratch=$(mktemp -d "$RUNNER_TEMP/utas-publish.XXXXXX")
finish_publish() {
  rm -rf -- "$scratch"
  # Fixed artifact names in this checkout; never remove app data or backups.
  rm -f -- release-image.tar.gz release-image-{0,1,2,3,4}.part
}
trap finish_publish EXIT
export DOCKER_CONFIG="$scratch/docker"
mkdir -m 700 "$DOCKER_CONFIG"
current=$(docker image inspect "$APP_IMAGE" --format '{{.Id}}' 2>/dev/null || true)
if [[ "$current" != "$EXPECTED_IMAGE_ID" ]]; then
  available=true
  for part in 0 1 2 3 4; do [[ -f "release-image-$part.part" ]] || available=false; done
  if $available; then
    source infra/deploy/image-cache.sh
    assemble_image "$EXPECTED_ARCHIVE_SHA256"
    gzip -dc release-image.tar.gz | docker load
  else
    echo 'Artifact unavailable; retrieving the same verified image from GHCR.'
    printf '%s' "$GH_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
    docker pull "$APP_IMAGE"
  fi
fi
[[ $(docker image inspect "$APP_IMAGE" --format '{{.Id}}') == "$EXPECTED_IMAGE_ID" ]] || exit 65
[[ $(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq '.object.sha') == "$RELEASE_SHA" ]] || exit 65
unset GH_TOKEN
release="${UTAS_DEPLOY_ROOT:-/var/www/utas-studio/prod}/releases/$RELEASE_SHA"
mkdir -p "$release"
for file in compose.yaml database.compose.yaml gateway.compose.yaml deploy.sh config.sh gateway.sh probe.py cleanup.sh assets.py bootstrap-db.py image-cache.sh; do
  install -m 600 "infra/deploy/$file" "$release/$file"
done
bash "$release/deploy.sh"
