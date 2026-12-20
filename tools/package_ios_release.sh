#!/usr/bin/env bash
# Build and package Cosmic Atlas ID for Apple App Store deployment.
#
# Usage:
#   ./tools/package_ios_release.sh                 # signed archive + .ipa (requires Xcode signing & TEAM_ID)
#   ./tools/package_ios_release.sh --unsigned      # unsigned Release .xcarchive.zip for verification
#
# Optional environment variables:
#   TEAM_ID=ABCDE12345       Apple Developer 10-char Team ID
#   BUNDLE_ID=com.org.app    Override PRODUCT_BUNDLE_IDENTIFIER
#   BUILD_NUMBER=2           Override CURRENT_PROJECT_VERSION
#   MARKETING_VERSION=1.0.1  Override MARKETING_VERSION
#   PROFILE_NAME="..."       Use an existing provisioning profile by name (manual signing;
#                            skips automatic profile creation, which fails on teams with no
#                            registered devices — required for App Store distribution here)
#
# Note: Archives are staged on APFS ($TMPDIR) and zipped with ditto --norsrc
# so exFAT volumes (like external USB drives) never inject ._* AppleDouble
# files inside the signed .app / .xcarchive bundle.

set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
PROJECT="$ROOT/ios/CosmicAtlasID.xcodeproj"
SCHEME="CosmicAtlasID"
DIST_DIR="$ROOT/ios/dist"
EXPORT_OPTS="$ROOT/ios/ExportOptions.plist"
ICON_PATH="$ROOT/ios/CosmicAtlasID/Assets.xcassets/AppIcon.appiconset/AppIcon.png"
JSC="/System/Library/Frameworks/JavaScriptCore.framework/Versions/Current/Helpers/jsc"

UNSIGNED=0
for arg in "$@"; do
  case "$arg" in
    --unsigned) UNSIGNED=1 ;;
    -h|--help)
      sed -n '2,15p' "$0"
      exit 0
      ;;
    *)
      echo "Unknown argument: $arg" >&2
      exit 1
      ;;
  esac
done

echo "==> 1. Rebuilding single-file web bundle (cosmic-atlas-id.html)"
python3 "$ROOT/tools/build_single_file.py"

echo "==> 2. Running unit tests and catalogue validator"
if command -v node >/dev/null 2>&1; then
  node "$ROOT/tests/test_core.js"
  node "$ROOT/tools/validate_data.js"
elif [[ -x "$JSC" ]]; then
  "$JSC" "$ROOT/scratch/run_tests.js"
  "$JSC" "$ROOT/scratch/run_validate.js"
else
  echo "WARNING: Neither node nor jsc found; skipping JS test suite." >&2
fi

echo "==> 3. Verifying AppIcon (1024x1024, no alpha)"
if [[ ! -f "$ICON_PATH" ]]; then
  echo "ERROR: Missing AppIcon at $ICON_PATH" >&2
  exit 1
fi
ICON_INFO="$(sips -g pixelWidth -g pixelHeight -g hasAlpha "$ICON_PATH")"
echo "$ICON_INFO"
echo "$ICON_INFO" | grep -q "pixelWidth: 1024" || { echo "ERROR: AppIcon width must be 1024" >&2; exit 1; }
echo "$ICON_INFO" | grep -q "pixelHeight: 1024" || { echo "ERROR: AppIcon height must be 1024" >&2; exit 1; }
if echo "$ICON_INFO" | grep -q "hasAlpha: yes"; then
  echo "ERROR: AppIcon must not contain an alpha channel for App Store submission" >&2
  exit 1
fi

STAGE_BASE="/private/tmp"
if [[ ! -d "$STAGE_BASE" || ! -w "$STAGE_BASE" ]]; then
  STAGE_BASE="${TMPDIR:-/tmp}"
fi
STAGE_DIR="$(mktemp -d "$STAGE_BASE/cosmic-atlas-release.XXXXXX")"
trap 'rm -rf "$STAGE_DIR"' EXIT
ARCHIVE_PATH="$STAGE_DIR/CosmicAtlasID.xcarchive"
DERIVED_DIR="$STAGE_DIR/DerivedData"
EXPORT_DIR="$STAGE_DIR/export"

VERSION_STR="${MARKETING_VERSION:-$(xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Release -showBuildSettings 2>/dev/null | awk -F' = ' '/MARKETING_VERSION =/{print $2; exit}')}"
BUILD_STR="${BUILD_NUMBER:-$(xcodebuild -project "$PROJECT" -scheme "$SCHEME" -configuration Release -showBuildSettings 2>/dev/null | awk -F' = ' '/CURRENT_PROJECT_VERSION =/{print $2; exit}')}"
VERSION_STR="${VERSION_STR:-1.0.0}"
BUILD_STR="${BUILD_STR:-1}"

XCODE_ARGS=(
  -project "$PROJECT"
  -scheme "$SCHEME"
  -configuration Release
  -destination "generic/platform=iOS"
  -derivedDataPath "$DERIVED_DIR"
  -archivePath "$ARCHIVE_PATH"
)

if [[ -n "${BUNDLE_ID:-}" ]]; then
  XCODE_ARGS+=("PRODUCT_BUNDLE_IDENTIFIER=$BUNDLE_ID")
fi
if [[ -n "${MARKETING_VERSION:-}" ]]; then
  XCODE_ARGS+=("MARKETING_VERSION=$MARKETING_VERSION")
fi
if [[ -n "${BUILD_NUMBER:-}" ]]; then
  XCODE_ARGS+=("CURRENT_PROJECT_VERSION=$BUILD_NUMBER")
fi

if [[ "$UNSIGNED" -eq 1 ]]; then
  echo "==> 4. Building UNSIGNED Release archive (verification only)"
  XCODE_ARGS+=("CODE_SIGNING_ALLOWED=NO" "CODE_SIGNING_REQUIRED=NO" "CODE_SIGN_IDENTITY=")
else
  if [[ -z "${TEAM_ID:-}" ]]; then
    echo "ERROR: TEAM_ID is required for signed App Store archives." >&2
    echo "       Re-run with: TEAM_ID=YOURTEAMID BUNDLE_ID=com.yourorg.cosmicatlasid $0" >&2
    echo "       Or run with --unsigned to produce a verification archive." >&2
    exit 1
  fi
  echo "==> 4. Building SIGNED Release archive (Team $TEAM_ID)"
  if [[ -n "${PROFILE_NAME:-}" ]]; then
    echo "    Using manual signing with profile: $PROFILE_NAME"
    XCODE_ARGS+=("DEVELOPMENT_TEAM=$TEAM_ID" "PROVISIONING_PROFILE_SPECIFIER=$PROFILE_NAME" "CODE_SIGN_STYLE=Manual")
    if [[ -n "${CODE_SIGN_IDENTITY_OVERRIDE:-}" ]]; then
      XCODE_ARGS+=("CODE_SIGN_IDENTITY=$CODE_SIGN_IDENTITY_OVERRIDE")
    fi
  else
    XCODE_ARGS+=("DEVELOPMENT_TEAM=$TEAM_ID" "-allowProvisioningUpdates")
  fi
fi

COPYFILE_DISABLE=1 xcodebuild archive "${XCODE_ARGS[@]}"

echo "==> 5. Checking archive cleanliness (no ._* AppleDouble files)"
if find "$ARCHIVE_PATH" -name '._*' | grep -q .; then
  echo "ERROR: Found ._* files inside archive!" >&2
  find "$ARCHIVE_PATH" -name '._*' >&2
  exit 1
fi

mkdir -p "$DIST_DIR"

if [[ "$UNSIGNED" -eq 1 ]]; then
  OUT_ZIP="$DIST_DIR/CosmicAtlasID-${VERSION_STR}+${BUILD_STR}-unsigned.xcarchive.zip"
  echo "==> 6. Packaging clean archive bundle -> $OUT_ZIP"
  rm -f "$OUT_ZIP"
  ditto -c -k --norsrc --keepParent "$ARCHIVE_PATH" "$OUT_ZIP"
  ls -lh "$OUT_ZIP"
  echo "DONE (unsigned verification archive). Sign with TEAM_ID=... to export an .ipa for App Store Connect."
else
  STAGE_OPTS="$STAGE_DIR/ExportOptions.plist"
  cp "$EXPORT_OPTS" "$STAGE_OPTS"
  /usr/libexec/PlistBuddy -c "Add :teamID string $TEAM_ID" "$STAGE_OPTS" 2>/dev/null || \
    /usr/libexec/PlistBuddy -c "Set :teamID $TEAM_ID" "$STAGE_OPTS"
  if [[ -n "${PROFILE_NAME:-}" ]]; then
    BUNDLE_ID_FINAL="${BUNDLE_ID:-com.appdeveloper365.cosmicatlasid}"
    /usr/libexec/PlistBuddy -c "Set :signingStyle manual" "$STAGE_OPTS" 2>/dev/null || \
      /usr/libexec/PlistBuddy -c "Add :signingStyle string manual" "$STAGE_OPTS"
    /usr/libexec/PlistBuddy -c "Add :provisioningProfiles dict" "$STAGE_OPTS" 2>/dev/null || true
    /usr/libexec/PlistBuddy -c "Add :provisioningProfiles:$BUNDLE_ID_FINAL string $PROFILE_NAME" "$STAGE_OPTS" 2>/dev/null || \
      /usr/libexec/PlistBuddy -c "Set :provisioningProfiles:$BUNDLE_ID_FINAL $PROFILE_NAME" "$STAGE_OPTS"
  fi

  echo "==> 6. Exporting App Store Connect .ipa"
  COPYFILE_DISABLE=1 xcodebuild -exportArchive \
    -archivePath "$ARCHIVE_PATH" \
    -exportPath "$EXPORT_DIR" \
    -exportOptionsPlist "$STAGE_OPTS" \
    -allowProvisioningUpdates

  OUT_ARCHIVE_ZIP="$DIST_DIR/CosmicAtlasID-${VERSION_STR}+${BUILD_STR}.xcarchive.zip"
  OUT_IPA="$DIST_DIR/CosmicAtlasID-${VERSION_STR}+${BUILD_STR}.ipa"
  rm -f "$OUT_ARCHIVE_ZIP" "$OUT_IPA"
  ditto -c -k --norsrc --keepParent "$ARCHIVE_PATH" "$OUT_ARCHIVE_ZIP"
  cp "$EXPORT_DIR/CosmicAtlasID.ipa" "$OUT_IPA"
  ls -lh "$OUT_ARCHIVE_ZIP" "$OUT_IPA"
  echo "DONE. Upload $OUT_IPA via Transporter or Xcode Organizer."
fi
