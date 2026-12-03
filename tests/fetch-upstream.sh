#!/usr/bin/env bash
set -euo pipefail

revision=223be954afa7b60c8637a44a43319524a185ea11
destination="$PWD/.upstream/$revision"
if [[ -f "$destination/.complete" ]]; then
  exit 0
fi
mkdir -p "$PWD/.upstream"
temporary=$(mktemp -d "$PWD/.upstream/download.XXXXXX")
trap 'rm -rf "$temporary"' EXIT
curl --fail --location --silent --show-error --retry 2 \
  "https://codeload.github.com/Darkatse/TauriTavern/tar.gz/$revision" \
  --output "$temporary/source.tar.gz"
mkdir "$temporary/source"
tar -xzf "$temporary/source.tar.gz" --strip-components=1 -C "$temporary/source"
touch "$temporary/source/.complete"
mv "$temporary/source" "$destination"
