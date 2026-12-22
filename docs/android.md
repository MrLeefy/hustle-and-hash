# Dizzys Diner on Android

The Android app ships the compiled game with Capacitor 8. A Vercel deployment updates the browser game and PWA. The Android package receives new code through Google Play. The game checks for updates on the title screen and venue map when no dialog or failed save needs attention.

## Test an update on a phone

The provisional application ID is `com.mrleefy.dizzysdiner`. Confirm the intended listing and ID before the first upload. Use a tester account eligible for this app and enable [Internal App Sharing](https://support.google.com/googleplay/android-developer/answer/9844679?hl=en) in the Play Store.

1. Upload the lower-version test APK through [Internal App Sharing](https://play.google.com/console/internal-app-sharing/). Install it on the phone from its Play link. Sideloading does not test Play updates.
2. Start a shift, pause it and return to the map. Record the shift, coins and upgrades.
3. Upload the higher-version APK for the same app. Open its Play link on the phone and leave the store page without installing the newer version.
4. Launch the installed app from its icon. On the title or map, tap **Update via Google Play** and accept Google's prompt. Try playing during the download. No install action should appear in a shift or on a receipt.
5. Once the download finishes, return to the map. Tap **Restart & update** or background the game from that menu to let Play finish. Verify the new version in Android app info and resume the saved shift. No new boost purchase should occur.
6. On another trial, decline or tap **Later**. Confirm there is no repeat prompt that session. Also test offline launch, an interrupted download and low storage.

Google documents the [internal sharing test sequence](https://developer.android.com/guide/playcore/in-app-updates/test) and [flexible update behavior](https://developer.android.com/guide/playcore/in-app-updates/kotlin-java). Play controls eligibility, availability and installation. The game never installs an APK itself.

## Build on Windows

Use Node 22.12+ with npm, JDK 21 and the Android SDK with platform 36. Set ANDROID_HOME to the SDK. From the repository root run the following in PowerShell.

```powershell
npm ci
npm run verify
npm run android:sync
.\android\gradlew.bat -p android :app:assembleDebug "-PplayVersionCode=1" "-PplayVersionName=1.0.0"
```

Copy `android/app/build/outputs/apk/debug/app-debug.apk` before building the next APK with code 2 and name 1.0.1. Google permits debug APKs for Internal App Sharing. Both builds can contain the same game code.

For a store release, sync again, set a version code higher than all previously uploaded releases and build an Android App Bundle. For example, if code 3 is unused and higher than all prior codes, run the following.

```powershell
.\android\gradlew.bat -p android :app:bundleRelease "-PplayVersionCode=3" "-PplayVersionName=1.0.2"
```

The bundle under `android/app/build/outputs/bundle/release/` is unsigned by default. Sign with the correct upload key using protected release tooling. Keep signing keys and passwords outside the repo. Run the Play internal testing track before a staged production release. See [Android signing](https://developer.android.com/studio/publish/app-signing).

## Scope before production

- Android currently uses device-local saves. The PWA retains its existing Clerk and cloud-save flow. Android cannot automatically read browser storage. Use a test profile. Before promising cross-device progress, implement a supported native Google sign-in flow, configure the API origin and test account recovery and guest migration.
- This integration handles app updates. It does not configure billing, ads, external checkout, a Play listing, or automatic publishing.
- `tests/unit/playUpdates.test.ts` tests the coordinator. `tests/e2e/play-updates.spec.ts` simulates the native side of the bridge. Confirm the actual Play dialog and install with the two-build test above.
