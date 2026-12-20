# Cosmic Atlas ID — App Store Submission Checklist

This project is wrapped as a native SwiftUI / `WKWebView` universal iOS & iPadOS app (`ios/CosmicAtlasID.xcodeproj`) embedding the offline single-file build (`cosmic-atlas-id.html`).

## Prepared in Repository
- [x] Universal target (`TARGETED_DEVICE_FAMILY = "1,2"`, iPhone + iPad), iOS 16.0+
- [x] Shared Xcode scheme (`CosmicAtlasID.xcscheme`) for CLI/CI archiving
- [x] 1024×1024 opaque RGB App Icon (`Assets.xcassets/AppIcon.appiconset/AppIcon.png`, no alpha)
- [x] Dark launch background matching `#050810` (`LaunchBackground.colorset`)
- [x] `ITSAppUsesNonExemptEncryption = false` in `Info.plist`
- [x] `PrivacyInfo.xcprivacy` declaring no tracking, no collected data, no required-reason native APIs
- [x] iOS safe-area insets (`viewport-fit=cover` + `env(safe-area-inset-*)`) and touch polish (no auto-zoom on inputs, no accidental text selection)
- [x] `WKWebView` hardening (`contentInsetAdjustmentBehavior = .never`, navigation restricted to local files, auto-reload if iOS terminates WebContent process)
- [x] Export options template (`ios/ExportOptions.plist`) and APFS-staged release script (`tools/package_ios_release.sh`, avoids `._*` AppleDouble files from exFAT volumes)

## Remaining Steps Requiring Your Apple Developer Account
1. **Replace placeholder Bundle Identifier**
   - Current: `com.example.cosmicatlasid`
   - Change `PRODUCT_BUNDLE_IDENTIFIER` in `ios/CosmicAtlasID.xcodeproj/project.pbxproj` (Debug & Release) to your unique reverse-DNS ID (e.g., `com.<yourorg>.cosmicatlasid`).
   - Register that exact App ID in **Apple Developer → Identifiers**.
2. **Sign in to Xcode & select your Team**
   - Open `ios/CosmicAtlasID.xcodeproj` in Xcode → Settings → Accounts → sign in with your Apple Developer account.
   - Select the `CosmicAtlasID` target → Signing & Capabilities → choose your **Team** (keeps Automatic Signing enabled).
3. **Create the signed Release archive & `.ipa`**
   ```bash
   TEAM_ID=YOURTEAMID BUNDLE_ID=com.yourorg.cosmicatlasid ./tools/package_ios_release.sh
   ```
   Or in Xcode: **Product → Archive → Distribute App → App Store Connect**.
4. **App Store Connect setup**
   - **App Name**: Cosmic Atlas ID
   - **Category**: Games → Trivia (Secondary: Education)
   - **Age Rating**: 4+ (no violence, UGC, ads, or web browsing)
   - **App Privacy**: **Data Not Collected** (all scores/progress stay on-device in `localStorage`)
   - **Pricing & Availability**: set as desired
   - **Support URL & Privacy Policy URL**: required by App Store Connect (a simple static page stating no data is collected)
   - **Screenshots**: capture from Simulator/device:
     - iPhone 6.9" (or 6.7") portrait/landscape
     - iPad 13" (required since `TARGETED_DEVICE_FAMILY = "1,2"`)
   - **Upload**: drag `ios/dist/CosmicAtlasID-1.0.0+1.ipa` into Apple **Transporter** or use Xcode Organizer.
5. **App Review Notes suggestion**
   > "Cosmic Atlas ID is a fully offline 3D astronomy identification game (Solar System to observable universe). All rendering (Three.js/WebGL), textures, and catalogue data are bundled locally inside the app; no account, network connection, or permissions are required. Player progress and scores are stored locally on-device."
