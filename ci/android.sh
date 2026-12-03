#!/usr/bin/env bash
set -euo pipefail

VERSION=$(tr -d '[:space:]' < version.txt)
if ! [[ "$VERSION" =~ ^[0-9]+\.[0-9]+\.[0-9]+$ ]]; then
  echo "::error::version.txt musi mieć postać 1.2.3 (jest: $VERSION)"
  exit 1
fi
TAG="v$VERSION"
APK="Taski-$VERSION.apk"

if [ -n "${KEYSTORE_B64:-}" ]; then
  echo "$KEYSTORE_B64" | base64 -d > "$RUNNER_TEMP/release.p12"
  export KEYSTORE_FILE="$RUNNER_TEMP/release.p12"
fi

npm run android
(cd android && gradle --no-daemon assembleRelease)
cp android/app/build/outputs/apk/release/app-release.apk "$APK"

if [ "${GITHUB_REF_NAME:-}" != "main" ]; then exit 0; fi
if gh release view "$TAG" >/dev/null 2>&1; then
  echo "Wydanie $TAG już jest, pomijam publikację"
  exit 0
fi
if [ -z "${KEYSTORE_FILE:-}" ]; then
  echo "::error::Brak sekretów KEYSTORE_B64 i KEYSTORE_PASSWORD, wydanie $TAG nie zostało opublikowane"
  exit 1
fi

awk -v v="$VERSION" '$0 == "## " v {f=1; next} /^## / {f=0} f && NF' CHANGELOG.md > notes.md
if [ ! -s notes.md ]; then git log -1 --format='- %s' > notes.md; fi
gh release create "$TAG" "$APK" --title "Taski $VERSION" --notes-file notes.md --target "$GITHUB_SHA"
