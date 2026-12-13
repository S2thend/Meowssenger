#!/usr/bin/env bash
# Run from the repository root. Only this step receives Android signing credentials.
set -euo pipefail
umask 077
tools="$ANDROID_HOME/build-tools/37.0.0"
tmp=$(mktemp -d "$RUNNER_TEMP/meow-sign.XXXXXXXX")
trap 'rm -f "$tmp/keystore" "$tmp/aligned.apk"; rmdir "$tmp"' EXIT

mapfile -t packages < <(find app-shell/src-tauri/gen/android/app/build/outputs/apk -name '*-release-unsigned.apk')
if (( ${#packages[@]} != 1 )); then
  echo "::error::Expected exactly one unsigned release APK."
  exit 1
fi
suffix=""
if [[ -n "${ANDROID_KEYSTORE_BASE64:-}" ]]; then
  : "${ANDROID_KEY_ALIAS:?Missing ANDROID_KEY_ALIAS}" "${ANDROID_KEYSTORE_PASSWORD:?Missing ANDROID_KEYSTORE_PASSWORD}"
  export ANDROID_KEY_PASSWORD="${ANDROID_KEY_PASSWORD:-$ANDROID_KEYSTORE_PASSWORD}"
  printf %s "$ANDROID_KEYSTORE_BASE64" | base64 --decode > "$tmp/keystore"
elif [[ -n "${ANDROID_KEY_ALIAS:-}${ANDROID_KEYSTORE_PASSWORD:-}${ANDROID_KEY_PASSWORD:-}" ]]; then
  echo "::error::Android signing secrets are incomplete."
  exit 1
else
  suffix="-test"
  echo "::warning::No release key configured. The test APK uses a one-time signing key."
  export ANDROID_KEY_ALIAS="meow-test"
  ANDROID_KEYSTORE_PASSWORD=$(openssl rand -hex 32)
  export ANDROID_KEYSTORE_PASSWORD ANDROID_KEY_PASSWORD="$ANDROID_KEYSTORE_PASSWORD"
  keytool -genkeypair -keystore "$tmp/keystore" -alias "$ANDROID_KEY_ALIAS" \
    -storepass:env ANDROID_KEYSTORE_PASSWORD -keypass:env ANDROID_KEY_PASSWORD \
    -storetype PKCS12 -keyalg RSA -keysize 3072 -validity 3650 -dname "CN=Meowssenger Test Build"
fi
mkdir -p packages
output="packages/Meowssenger-$TAG-android-arm64$suffix.apk"
"$tools/zipalign" -f -P 16 4 "${packages[0]}" "$tmp/aligned.apk"
"$tools/apksigner" sign --ks "$tmp/keystore" --ks-key-alias "$ANDROID_KEY_ALIAS" \
  --ks-pass env:ANDROID_KEYSTORE_PASSWORD --key-pass env:ANDROID_KEY_PASSWORD \
  --v4-signing-enabled false --out "$output" "$tmp/aligned.apk"
"$tools/apksigner" verify --verbose --print-certs "$output"
"$tools/zipalign" -c -P 16 4 "$output"
