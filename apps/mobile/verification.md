# Mobile booking verification

This record covers mobile travel stories #364 through #367, verified on 2026-11-28.
Each target searched, selected a returned flight and fare, and submitted fictional traveler data.
Each target received a successful Java booking and payment response, then displayed its confirmation.

## Shared backend

- Source revision: `6e3ebbc16ae9790633b4f290109fe3db2bbbb846`.
- Docker image `demo-ota:mobile-6e3ebbc` was built from that revision. Its digest is `sha256:3e4a17991d0fb54fbad517c88fa735166ba4bba57ac2a5caaf1b63689ffc8e8c`.
- One container served all four apps. Its name is `demo-ota-mobile-java`, its ID is `cc73e7e4cf5a64f0b5511e64feffddfeea84090d7bd463d153be683803aafc2c`, and its host port is `18080`.
- No changes were made to `services/travel-ota`, `services/ota-sandbox`, or `docker/`.
  Android emulators used `http://10.0.2.2:18080`. iOS Simulators used `http://127.0.0.1:18080`.
- `node scripts/mobile-backend-smoke.mjs --base-url http://127.0.0.1:18080` passed twice before the app runs.
  It exercised the real search, book, and pay APIs.
- The container's sandbox delivery list recorded the four app booking IDs and confirmation numbers shown below.
  The list reports sandbox authorizations. Each app received payment `SUCCESS` from the Java API before showing its confirmation.
- After the booking runs, the same image was started as a second container for network retry checks.
  It used the same port and backend code. Its ID was `5570d8515fbbe3490ee22acf6ea090a409d01a75709e88139961301e9cae956e`.
- One additional smoke run on that second container returned a booking without a valid payment amount or currency.
  It stopped before payment. This does not change the four recorded successful app bookings, but it shows the hosted provider's booking response can vary.

## App runs

| Target | Runtime and build | Booking evidence |
| --- | --- | --- |
| Native Android | Pixel emulator, Android 15, API 35; JDK 21.0.2; Gradle 8.11.1. Build cwd: `apps/mobile/native-android`. Command: `./gradlew assembleDebug` with the Android SDK configured. Installed as `dev.demoota.android`. | Maestro 2.12.1 passed search, selection, booking, payment, and visible confirmation. Confirmation `G01ZOM`, booking `BK1795901815390`. [Screenshot](screenshots/native-android.png). |
| Native iOS | iPhone 18 Pro Simulator, iOS 27.2; Xcode 27.2; Swift 6.4.2. Build cwd: `apps/mobile/native-ios`. Command: `xcodebuild -project NativeTravel.xcodeproj -scheme NativeTravel -destination 'generic/platform=iOS Simulator' -derivedDataPath build build`. Installed as `dev.demoota.ios`. | Maestro 2.12.1 passed search, selection, booking, payment, and visible confirmation. Confirmation `0W0VXV`, booking `BK1795901966833`. [Screenshot](screenshots/native-ios.png). |
| React Native Android | Pixel emulator, Android 15, API 35 arm64; Expo SDK 58.1.0; React Native 0.88.1; Node 26.7.0; npm 11.19.0; Java 21. Build cwd: `apps/mobile/react-native/android`. Command: `./gradlew assembleDebug -PreactNativeArchitectures=arm64-v8a` after Expo prebuild, with the Android SDK configured. Metro ran with `npx expo start --dev-client --android`. | `npm run typecheck` passed. Maestro 2.12.1 passed the booking journey. Confirmation `RH58HE`, booking `BK1795903177579`. [Screenshot](screenshots/react-native-android.png). |
| React Native iOS | iPhone 18 Pro Simulator, iOS 27.2; Expo SDK 58.1.0; React Native 0.88.1; Node 26.7.0; npm 11.19.0; Xcode 27.2; CocoaPods 1.17.0. Build cwd: `apps/mobile/react-native`. Command: `xcodebuild -quiet -workspace ios/TravelOTA.xcworkspace -scheme TravelOTA -sdk iphonesimulator -destination 'generic/platform=iOS Simulator' -derivedDataPath /tmp/travel-ota-rn-derived CODE_SIGNING_ALLOWED=NO build`. Installed as `dev.demoota.reactnative`; its JavaScript bundle loaded from Metro on port 8081. | Maestro 2.12.1 passed the booking journey. Confirmation `AECYW9`, booking `BK1795903727782`. [Screenshot](screenshots/react-native-ios.png). |

All apps use the same API contract in [backend-contract.md](backend-contract.md).
They expose matching accessibility IDs and use the flight and fare IDs returned by search.
Each app uses the booking ID returned by the booking response for payment.
Departure dates are dynamic and passenger and payment details are fictional.
The app directories contain no tracing or recording instrumentation, credentials, or recording configuration.

## GitHub Actions

The `Mobile app builds` workflow builds the native Android, native iOS, React Native Android, and React Native iOS targets when `apps/mobile/` changes. It runs the React Native TypeScript check. These are compile checks; they do not launch UI flows or exercise replay.

## Failure and empty-results behavior

All four apps displayed their network error state while the second container's bridge network was disconnected.
After reconnecting it, each app retried search and displayed results again.
Maestro 2.12.1 exercised this on the Android 15 emulator and iOS 27.2 simulator.
Native Android uses its Retry button; native iOS retries with Search flights; both React Native targets use Try again.

The empty state offers another future departure date, but a live empty result was not observed.
The hosted provider returned flights for both the expected LHR to CDG query and an unsupported route and date.
The contract describes the source behavior and provider responses in [backend-contract.md](backend-contract.md).

## Four-app matrix rerun, 2026-11-29

The pytest-native selection passed all four app bookings and the native Android
empty-results case against one unmodified Java backend image. The test-only empty
response fixture was used only for the empty-results case; the four bookings used
the Java backend and its real booking/payment APIs.

- Command: `ANDROID_HOME=… ANDROID_SDK_ROOT=… ANDROID_SERIAL=emulator-5554 IOS_SIMULATOR_UDID=9FE49BBE-A67B-4A8D-AEBB-3CCF81A41B8C make blackbox-e2e ENV=local BLACKBOX_SUITE=mobile_travel_booking`.
- Backend image digest: `sha256:0e8dffcd4a1502104dc62bad9cecae944b23115d6c48329cb180a8e1b0f4fd96`.
- One backend container: `6494be537ae319e4d7cca74130c20877136863690b7cb2c7116ec57e5aeaa924`, host port `61412`.
- Result: `1 passed, 78 deselected` in 806.99 seconds.
- Native Android, emulator `emulator-5554`: booking `BK1795943693467`, confirmation `ZZED0R`. [Current screenshot](screenshots/native-android.png).
- Native iOS, simulator `9FE49BBE-A67B-4A8D-AEBB-3CCF81A41B8C`: booking `BK1795943870183`, confirmation `7OVS6J`. [Current screenshot](screenshots/native-ios.png).
- React Native Android, emulator `emulator-5554`: booking `BK1795944067526`, confirmation `3WF1YG`. [Current screenshot](screenshots/react-native-android.png).
- React Native iOS, simulator `9FE49BBE-A67B-4A8D-AEBB-3CCF81A41B8C`: booking `BK1795944358956`, confirmation `KX1ZAT`. [Current screenshot](screenshots/react-native-ios.png).
- Native Android empty-results case: one search for `2026-12-13` rendered the empty-results screen. [Empty-results screenshot](screenshots/native-android-empty.png). The test-only response fixture did not modify the app or Java image.
- Artifacts were collected under `/var/folders/br/gz6fstpd5zj2kzcyp5l9ph8h0000gn/T/travel-booking-dKM62J/`. The 89-second native Android Maestro recording shows the run through payment entry and ends before payment submission. The completed booking is shown in the confirmation screenshot above. The recording is published with the bilingual walkthrough at `document-website/public/videos/ui-testing/mobile-travel-booking.mp4`.

This run supersedes the earlier 2026-11-28 app-run table and the initial 2026-11-29 run. The earlier rows preserve the original run records; current screenshots and IDs above correspond to the pytest-native rerun.
