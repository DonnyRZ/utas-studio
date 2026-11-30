#!/usr/bin/env bash
# Each artifact contains a different part filename, so parallel extraction cannot collide.
assemble_image() {
  local expected=${1:?Archive checksum required} part
  [[ "$expected" =~ ^[a-f0-9]{64}$ ]] || return 65
  for part in 0 1 2 3 4; do
    [[ -f "release-image-$part.part" && ! -L "release-image-$part.part" ]] || return 66
  done
  cat release-image-{0,1,2,3,4}.part > release-image.tar.gz
  printf '%s  release-image.tar.gz\n' "$expected" | sha256sum -c -
}
