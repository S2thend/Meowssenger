#!/usr/bin/env bash
set -euo pipefail
# Run in app-shell on the corresponding GitHub runner.
bundle=src-tauri/target/release/bundle
mkdir -p ../packages
prefix="../packages/Meowssenger-$TAG"
case "$1" in
  linux)
    npm run build -- --ci --bundles deb appimage
    cp "$bundle"/deb/*.deb "$prefix-linux-x64.deb"
    cp "$bundle"/appimage/*.AppImage "$prefix-linux-x64.AppImage"
    dpkg-deb --info "$prefix-linux-x64.deb"
    ;;
  windows)
    npm run build -- --ci --bundles nsis
    cp "$bundle"/nsis/*.exe "$prefix-windows-x64-setup.exe"
    ;;
  macos)
    rustup target add aarch64-apple-darwin x86_64-apple-darwin
    npm run build -- --ci --target universal-apple-darwin --bundles dmg --config '{"bundle":{"macOS":{"signingIdentity":"-"}}}'
    bundle=src-tauri/target/universal-apple-darwin/release/bundle
    app="$bundle/macos/Meowssenger.app"
    lipo -verify_arch arm64 x86_64 "$app"/Contents/MacOS/meowssenger
    codesign --verify --deep --strict "$app"
    cp "$bundle"/dmg/*.dmg "$prefix-macos-universal.dmg"
    ;;
  *) exit 1 ;;
esac
