# Native Android travel app

This Kotlin app searches the real Travel OTA Java service, books a returned LHR to CDG fare, and pays with the sandbox card. It contains no instrumentation or credentials.

## Requirements

- Android Studio with Android SDK Platform 35 and an Android Emulator.
- JDK 17 or newer. This run used JDK 21.0.2.
- The checked-in Gradle wrapper downloads Gradle 8.11.1. The project uses Android Gradle Plugin 8.7.2 and Kotlin 2.0.21.

Set `ANDROID_HOME` to your Android SDK directory before building. Android Studio uses `~/Library/Android/sdk` by default on macOS. Keep any machine-specific SDK path in an ignored `local.properties` file instead of committing it.

## Start the backend

From the `demo-ota` repository root, build and start the unmodified Java service:

```sh
docker build -f docker/Dockerfile.java -t demo-ota:mobile-java .
docker run --rm --name demo-ota-mobile-java -p 18080:8080 demo-ota:mobile-java
```

The Android Emulator reaches the host at `http://10.0.2.2:18080`. The app uses that address in `app/src/main/java/dev/demoota/android/TravelApi.kt`. For a physical Android device, replace the address with the Mac's reachable LAN address and keep cleartext access limited to the debug build.

## Build and run

From this directory, build the debug APK:

```sh
./gradlew assembleDebug
```

Install and launch it on a running emulator:

```sh
adb install -r app/build/outputs/apk/debug/app-debug.apk
adb shell monkey -p dev.demoota.android 1
```

Search defaults to 14 days in the future. You can choose another future date. If the API returns no flights, select **Choose another date** and search again. The app keeps traveler fields when a request fails so you can retry.

Use fictional traveler data. The card form starts with the public sandbox test card `4111111111111111`, expiry `12/28`, and CVV `123`. Do not enter a real card or identity number.

Restart the Docker container to clear local booking data. A new `--rm` container starts with the clean database seed and a fresh in-memory sandbox delivery list.

The app exposes stable automation IDs for `origin`, `destination`, `departureDate`, `searchFlights`, `availableFlights`, `selectFlight`, `chooseFare`, `firstName`, `lastName`, `passportNumber`, `nationality`, `email`, `phone`, `continueToPayment`, `cardNumber`, `nameOnCard`, `expiryDate`, `securityCode`, `pay`, and `bookingConfirmed`.
