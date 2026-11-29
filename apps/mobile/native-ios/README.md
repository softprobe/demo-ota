# Native iOS travel app

This SwiftUI app searches, books, and pays through the existing Travel OTA service. It has no SDK instrumentation or capture code. The shared API and Docker setup are in [`../backend-contract.md`](../backend-contract.md).

## Requirements

- Xcode 27.2 with the iOS 27.2 Simulator runtime. The app targets iOS 17 or later.
- A booted iPhone simulator for the install and launch steps.
- The Java backend container on the same Mac, mapped to port `18080`.

This workspace run used Xcode 27.2, Swift 6.4.2, and the iOS 27.2 Simulator runtime. The Xcode project is checked in, so XcodeGen is not required to build or run the app. `project.yml` records the project settings for optional regeneration.

## Build and run

Start the unchanged Java backend by following the Docker steps in the [shared contract](../backend-contract.md). Keep the same container running for the native and React Native app runs.

Build the simulator app from this directory:

```sh
xcodebuild -project NativeTravel.xcodeproj -scheme NativeTravel -destination 'generic/platform=iOS Simulator' -derivedDataPath build build
```

Boot an iPhone simulator in Xcode, then install and launch the app:

```sh
xcrun simctl install booted build/Build/Products/Debug-iphonesimulator/NativeTravel.app
xcrun simctl launch booted dev.demoota.ios
```

The iOS Simulator reaches the Docker host at `http://127.0.0.1:18080`. The app sends search requests for London Heathrow (`LHR`) to Paris Charles de Gaulle (`CDG`). The departure date starts 14 days ahead and can be changed to another future date.

The form uses fictional traveler details and the sandbox card shown in the app. Do not enter a real passport number or card. Start a new `docker run --rm` container to reset local booking data. The app does not depend on a prior booking.

For a physical iPhone, change the `baseURL` in `Sources/TravelAPIClient.swift` to the Mac's reachable LAN address and allow local HTTP for the demo build. Physical-device verification is not included in this simulator run.

The controls use the stable accessibility identifiers listed in the [shared contract](../backend-contract.md).
