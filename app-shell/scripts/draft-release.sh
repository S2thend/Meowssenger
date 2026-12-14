#!/usr/bin/env bash
# Run from the repository root after downloading all four jobs' artifacts.
set -euo pipefail
[[ "$GITHUB_REF" == refs/heads/main && "$TAG" =~ ^v[0-9]+\.[0-9]+\.[0-9]+$ ]]
prefix="Meowssenger-$TAG"
desktop=("$prefix-linux-x64.deb" "$prefix-linux-x64.AppImage" "$prefix-windows-x64-setup.exe" "$prefix-macos-universal.dmg")
apk="$prefix-android-arm64.apk"
notes="$RUNNER_TEMP/notes.md"
{
  printf 'Built from `main` at [%s](https://github.com/%s/commit/%s).\n\n' "$GITHUB_SHA" "$GITHUB_REPOSITORY" "$GITHUB_SHA"
  echo '- Linux x64 · DEB and AppImage. Make the AppImage executable before opening it.'
  echo '- Windows x64 · NSIS installer without an Authenticode signature.'
  echo '- macOS · Universal DMG for Apple silicon and Intel. Ad-hoc signed, without Apple notarization.'
  if [[ -f "packages/$prefix-android-arm64-test.apk" ]]; then
    apk="$prefix-android-arm64-test.apk"
    echo '- Android ARM64 · **Test APK with a one-time key.** A later build cannot update this installation in place. Back up local chats before uninstalling.'
  else
    echo '- Android ARM64 · APK signed with the configured release key.'
  fi
  printf '\nVerify each download against `SHA256SUMS.txt`.\n'
  if [[ -f "docs/releases/$TAG.md" ]]; then
    printf '\n'
    cat "docs/releases/$TAG.md"
  fi
} > "$notes"
(
  cd packages
  files=("${desktop[@]}" "$apk")
  for file in "${files[@]}"; do
    [[ -s "$file" ]] || { echo "::error::Missing or empty $file"; exit 1; }
  done
  sha256sum "${files[@]}" > SHA256SUMS.txt
  sha256sum -c SHA256SUMS.txt
)
# An existing version may already be published or edited by a maintainer.
# Do not replace its files or move its tag on a subsequent main push.
releases=$(gh api --paginate "repos/$GITHUB_REPOSITORY/releases?per_page=100" --jq '.[].tag_name')
tags=$(gh api "repos/$GITHUB_REPOSITORY/git/matching-refs/tags/$TAG" --jq '.[].ref')
if grep -Fxq "$TAG" <<< "$releases" || grep -Fxq "refs/tags/$TAG" <<< "$tags"; then
  echo "::notice::$TAG already exists. The original release is unchanged. New packages are available in this run."
  exit 0
fi
assets=()
for file in "${desktop[@]}" "$apk" SHA256SUMS.txt; do assets+=("packages/$file"); done
# Only the explicitly approved 2.0.0 release commit may publish after upload.
# All other main builds still stop at a draft for review.
visibility=(--draft)
if [[ "$TAG" == v2.0.0 && "$(git log -1 --format='%(trailers:key=Publish-Release,valueonly)' "$GITHUB_SHA")" == "$TAG" ]]; then
  visibility=(--latest)
fi
gh release create "$TAG" "${assets[@]}" "${visibility[@]}" --target "$GITHUB_SHA" --title "Meowssenger $TAG" --notes-file "$notes"
