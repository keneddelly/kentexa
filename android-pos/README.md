# KenteXa POS — Android app (Play Store)

A separate Play Store app, `com.kentexa.pos`, that opens the till (`https://kentexa.com/pos`)
full screen, as a Trusted Web Activity. It is independent of the KenteXa app in `android/`,
which is not changed by this folder.

## Before the first upload (owner)
1. Create the app "KenteXa POS" in Google Play Console with package name `com.kentexa.pos`.
2. Create or choose the upload key (kept outside this repository, as for the KenteXa app).
3. From Play Console → Setup → App integrity, copy the **App signing key certificate SHA-256**.
4. Send that fingerprint. It is added to `bishoo-frontend/public/.well-known/assetlinks.json`
   (a second entry for `com.kentexa.pos`) so the till opens with no browser bar. Until then the
   app still works but shows the address bar.

## Build
From `android-pos/`, with JDK 17 and the Android SDK installed:

    gradle bundleRelease

The unsigned bundle is at `app/build/outputs/bundle/release/app-release.aab`. Sign it with the
upload key and upload it to the KenteXa POS track in Play Console. Each upload needs a higher
`VERSION_CODE` than the last one.

## Not included yet
- A CI job for this bundle (the KenteXa workflow only builds `android/`).
- Store screenshots and listing text for the POS app.
