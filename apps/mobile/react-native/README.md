# Travel OTA React Native app

This React Native demo searches live London Heathrow to Paris Charles de Gaulle flights, books a returned fare, and pays with sandbox data. It uses the existing Java API and includes no tracing SDK, capture code, credentials, or recording configuration.

## Requirements

The app was created with Expo SDK 58.1.0 and React Native 0.88.1. Use these local tools:

- Node.js 26.7.0 and npm 11.19.0.
- Android Studio with Android SDK Platform 37 (compile SDK), Build Tools 36.0.0, NDK 27.1.12297006, and CMake 3.22.1; Java 21; and an Android emulator. Expo prebuild generates the Android project with a Gradle 9.4.1 wrapper. Git ignores the generated `android/` directory. The app targets Android API 36.
- macOS with Xcode 27.2, the iOS 27.2 Simulator runtime, and CocoaPods 1.17.0.

The commands below build local development apps. They do not use Expo Go or a cloud build service. See [Expo local app development](https://docs.expo.dev/guides/local-app-development/) for details.

## Build and run

Start the Docker backend from the repository root. Follow [the shared backend contract](../backend-contract.md) for its build command and reset behavior. Keep that container running for both platform targets.

Install the JavaScript dependencies from this directory:

```sh
npm install
```

Generate the Android project and build a debug APK without installing or launching it:

```sh
npx expo prebuild --platform android --no-install
cd android
ANDROID_HOME="$HOME/.local/share/android-sdk" ANDROID_SDK_ROOT="$HOME/.local/share/android-sdk" ./gradlew assembleDebug
```

For an arm64 Android Emulator, limit that build invocation to its ABI to save build time:

```sh
ANDROID_HOME="$HOME/.local/share/android-sdk" ANDROID_SDK_ROOT="$HOME/.local/share/android-sdk" ./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a
```

The debug APK is written to `android/app/build/outputs/apk/debug/app-debug.apk`.

Generate the iOS project, install CocoaPods, and build an iOS Simulator app without launching a simulator:

```sh
npx expo prebuild --platform ios --no-install
cd ios && pod install
cd ..
xcodebuild -workspace ios/TravelOTA.xcworkspace -scheme TravelOTA -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath /tmp/travel-ota-rn-derived CODE_SIGNING_ALLOWED=NO build
```

Expo generates the native projects from `app.json`; those generated directories are ignored by Git. To build, install, and launch on a simulator during development, use `npx expo run:android` or `npx expo run:ios`. These commands use local development builds, not Expo Go or a cloud build service. See [Expo local app development](https://docs.expo.dev/guides/local-app-development/) for details.

Check TypeScript without building either app:

```sh
npm run typecheck
```

## Booking journey

The app starts with London Heathrow (`LHR`) and Paris Charles de Gaulle (`CDG`). The departure date defaults to 14 days after the current local date. Open **Departure date** to choose another date. The picker does not allow dates before today.

The app selects flights and fares from the live API response. Fictional traveler details and the sandbox card are prefilled so you can edit them or complete the demo quickly. The card number is `4111111111111111`, the expiry is `12/28`, and the security code is `123`. Do not enter real identity or card data.

The Android Emulator reaches the backend at `http://10.0.2.2:18080`. The iOS Simulator reaches it at `http://127.0.0.1:18080`. For a physical device, change the platform address in `src/api.ts` to a reachable Mac LAN address and enable local network access on that device.

The app shows an empty-results message when the search returns no selectable fares. Network and API errors keep the current form values and offer a retry. A fresh Docker container with `--rm` clears local booking data.

## Local network setting

The development app allows HTTP to reach the local Docker service. Android sets `usesCleartextTraffic` through `expo-build-properties`. iOS allows local networking through `NSAppTransportSecurity.NSAllowsLocalNetworking`. Keep this app for local testing. Do not publish it as a production app.
