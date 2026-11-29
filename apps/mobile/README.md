# Run a mobile booking test

From the repository root, start one Android emulator or boot one iPhone simulator, then run:

```sh
node scripts/mobile-booking-test.mjs --target native-android
```

Choose `native-ios`, `react-native-android`, or `react-native-ios` to test another client. Use `all` with both devices booted to use one Java container for four bookings. Install Docker, Node.js, and Maestro CLI before you start. Follow the build prerequisites for [native Android](native-android/README.md), [native iOS](native-ios/README.md), or [React Native](react-native/README.md). Android builds need `ANDROID_HOME`, Android Platform-Tools on `PATH`, and JDK 21. React Native iOS builds also need CocoaPods. If multiple devices are connected or booted, set `ANDROID_SERIAL` or `IOS_SIMULATOR_UDID` to the device to test.

The command builds the app, installs it on the selected device, starts the plain Java backend on a free host port, and runs the checked-in Maestro booking flow. Search uses live NDC demo inventory, so Docker needs internet access. All traveler and payment data is fictional. The command prints the directory containing the JUnit report and confirmation screenshot; the native Android run also saves an MP4 recording. Repeating it creates a new booking, a new report directory, and a fresh database. The local flow uses no model provider, model key, or Blackbox account.

Native Android also runs a separate UI check with a controlled empty search response. The booking test always sends requests directly to the real Java service.
