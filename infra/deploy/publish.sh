#!/usr/bin/env bash
set -Eeuo pipefail
umask 077
[[ "$GITHUB_REPOSITORY" == DonnyRZ/utas-studio && "$GITHUB_REF" == refs/heads/main && "$GITHUB_EVENT_NAME" == push ]] || exit 64
[[ "$RELEASE_SHA" =~ ^[a-f0-9]{40}$ && "$RELEASE_SHA" == "$GITHUB_SHA" ]] || exit 64
[[ $(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq '.object.sha') == "$RELEASE_SHA" ]] || exit 65
scratch=$(mktemp -d "$RUNNER_TEMP/utas-publish.XXXXXX")
trap 'rm -rf -- "$scratch"' EXIT
export DOCKER_CONFIG="$scratch/docker"
mkdir -m 700 "$DOCKER_CONFIG"
printf '%s' "$GH_TOKEN" | docker login ghcr.io -u "$GITHUB_ACTOR" --password-stdin
docker pull "$APP_IMAGE"
[[ $(gh api "repos/$GITHUB_REPOSITORY/git/ref/heads/main" --jq '.object.sha') == "$RELEASE_SHA" ]] || exit 65
unset GH_TOKEN
release="/var/www/utas-studio/prod/releases/$RELEASE_SHA"
mkdir -p "$release"
for file in compose.yaml database.compose.yaml gateway.compose.yaml deploy.sh config.sh gateway.sh probe.py cleanup.sh assets.py bootstrap-db.py; do
  install -m 600 "infra/deploy/$file" "$release/$file"
done
bash "$release/deploy.sh"
