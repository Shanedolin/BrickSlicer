#!/bin/sh
# Local Apple Silicon build only. No signing identity or keychain is required.
set -eu
bundle="dist/mac-arm64/BrickSlicer.app"
/usr/bin/codesign --force --deep --sign - --timestamp=none "$bundle"
/usr/bin/codesign --verify --deep --strict "$bundle"
