#!/usr/bin/env bash
set -euo pipefail
# Run in app-shell on the corresponding GitHub runner.
version=$(node scripts/version.mjs)
[[ "$TAG" == "$version" ]] || { echo "::error::Expected $version, got $TAG"; exit 1; }
# The restored Cargo target can contain installers from earlier releases.
installer="Meowssenger_${version#v}"
bundle=src-tauri/target/release/bundle
mkdir -p ../packages
prefix="../packages/Meowssenger-$TAG"
case "$1" in
  linux)
    npm run build -- --ci --bundles deb appimage
    cp "$bundle/deb/${installer}_amd64.deb" "$prefix-linux-x64.deb"
    cp "$bundle/appimage/${installer}_amd64.AppImage" "$prefix-linux-x64.AppImage"
    dpkg-deb --info "$prefix-linux-x64.deb"
    ;;
  windows)
    npm run build -- --ci --bundles nsis
    cp "$bundle/nsis/${installer}_x64-setup.exe" "$prefix-windows-x64-setup.exe"
    ;;
  macos)
    rustup target add aarch64-apple-darwin x86_64-apple-darwin
    # Explicitly retain the .app for verification. DMG-only builds remove it.
    npm run build -- --ci --target universal-apple-darwin --bundles app dmg --config '{"bundle":{"macOS":{"signingIdentity":"-"}}}'
    bundle=src-tauri/target/universal-apple-darwin/release/bundle
    app="$bundle/macos/Meowssenger.app"
    binary=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleExecutable' "$app/Contents/Info.plist")
    lipo "$app/Contents/MacOS/$binary" -verify_arch arm64 x86_64
    codesign --verify --deep --strict "$app"
    cp "$bundle/dmg/${installer}_universal.dmg" "$prefix-macos-universal.dmg"
    ;;
  *) exit 1 ;;
esac
