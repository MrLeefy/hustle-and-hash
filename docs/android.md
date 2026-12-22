# Dizzys Diner on Android

The Android app ships the compiled game with Capacitor 8. A Vercel deployment updates the browser game and PWA. The Android package receives new code through Google Play. The game checks for updates on the title screen and venue map when no dialog or failed save needs attention.

## Recover a career with Google

1. In the browser game, sign in to the Google account that owns the career. Wait for **Synced** and record coins, stars, an upgrade and a wardrobe item. Keep the old installation.
2. Install build 3 or newer. Tap **Sign in** on the title screen, choose **Continue with Google** in the system browser and use that same account. Approve access and return to the app. Wait for **Synced** before spending coins. Check the four recorded values.
3. Complete a shift or buy an item on Android. Wait for **Synced**, then reopen the browser game and tap **Sync Now** in the account panel. Check the change. Repeat after airplane mode, reconnect and a cold launch. Canceling Google sign-in must leave local play available.
4. Use separate test accounts to check sign-out and switching. Signing out disconnects this installation. The system browser can still remember its own Google and Clerk sessions.

Only signed-in careers sync across devices. Browser guest data stays in that browser. On Android the first account inherits the existing local career. After sign-out, guest play and each other account use separate local saves. Unfinished shifts are local to each profile and installation.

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
.\android\gradlew.bat -p android :app:assembleDebug "-PplayVersionCode=3" "-PplayVersionName=1.1.0"
```

Copy `android/app/build/outputs/apk/debug/app-debug.apk` before building the next APK with code 4 and name 1.1.1. Google permits debug APKs for Internal App Sharing. Both builds can contain the same game code.

For a store release, sync again, set a version code higher than all previously uploaded releases and build an Android App Bundle. For example, if code 5 is unused and higher than all prior codes, run the following.

```powershell
.\android\gradlew.bat -p android :app:bundleRelease "-PplayVersionCode=5" "-PplayVersionName=1.1.2"
```

The bundle under `android/app/build/outputs/bundle/release/` is unsigned by default. Sign with the correct upload key using protected release tooling. Keep signing keys and passwords outside the repo. Run the Play internal testing track before a staged production release. See [Android signing](https://developer.android.com/studio/publish/app-signing).

## Scope before production

- Android uses [AppAuth](https://github.com/openid/AppAuth-Android) with authorization code + PKCE in the system browser. The Clerk public client **Dizzys Diner Android** has callback `com.mrleefy.dizzysdiner://auth/callback` and scopes `profile email offline_access`. The Android Keystore protects the session. The WebView only receives profile and save data. Deploy the matching `api/save.ts` at `https://dizzys-diner.vercel.app/api/save` before testing. It checks the client and uses the same verified Clerk user ID as the PWA.
- The existing web game uses a Clerk development instance. Before public release, set up the production Google connection, branding and public PKCE client. Plan account migration and preserve the mapping from existing Clerk user IDs to Neon rows. Coordinate the issuer and client ID in `DinerAccountPlugin.java`, allowed client in `api/save.ts`, web keys and server credentials. Never bundle a client secret. Verify real-device recovery before switching users over.
- `tests/e2e/native-account.spec.ts` simulates the Android bridge. `tests/unit/nativeAccountApi.test.ts` checks client restrictions and cross-platform save keys with mock services. Neither supplies a real Google account.
- This integration handles app updates. It does not configure billing, ads, external checkout, a Play listing, or automatic publishing.
- `tests/unit/playUpdates.test.ts` tests the coordinator. `tests/e2e/play-updates.spec.ts` simulates the native side of the bridge. Confirm the actual Play dialog and install with the two-build test above.
