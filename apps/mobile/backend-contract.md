# Mobile travel backend contract

This reference maps the mobile booking journey to the existing Travel OTA API. The apps own their screens and HTTP clients. `services/travel-ota` owns search, booking, payment orchestration, and persistence. The Docker `java` image also starts PostgreSQL and the payment and notification sandbox. The service requests flight inventory from the hosted NDC 21.3 demo endpoint.

See [mobile booking verification](verification.md) for the exact simulator runs, shared container identity, and final booking screenshots.

The mobile clients live in `apps/mobile/native-android`, `apps/mobile/native-ios`, and `apps/mobile/react-native`. They use only the Travel OTA HTTP API and include no recording or tracing configuration.

## Booking journey

Each app presents these outcomes in order:

1. Search London Heathrow to Paris Charles de Gaulle for a future date.
2. Show available flights and at least one selectable fare.
3. Collect fictional traveler and contact details.
4. Submit the booking and collect sandbox payment.
5. Show the returned confirmation number after payment reports `SUCCESS`.

Keep these accessible control names consistent across apps: `Origin`, `Destination`, `Departure date`, `Search flights`, `Available flights`, `Select flight`, `Choose fare`, `First name`, `Last name`, `Passport number`, `Nationality`, `Email`, `Phone`, `Continue to payment`, `Card number`, `Name on card`, `Expiry date`, `Security code`, `Pay`, and `Booking confirmed`. Show a recoverable error when the network, search, booking, or payment request fails. Show an empty-results message when `flights` is empty. Keep the current form values so the user can retry.

Keep these automation IDs the same across all apps:

| Accessible control | Automation ID |
| --- | --- |
| Origin | `origin` |
| Destination | `destination` |
| Departure date | `departureDate` |
| Search flights | `searchFlights` |
| Available flights | `availableFlights` |
| Select flight | `selectFlight` |
| Choose fare | `chooseFare` |
| First name | `firstName` |
| Last name | `lastName` |
| Passport number | `passportNumber` |
| Nationality | `nationality` |
| Email | `email` |
| Phone | `phone` |
| Continue to payment | `continueToPayment` |
| Card number | `cardNumber` |
| Name on card | `nameOnCard` |
| Expiry date | `expiryDate` |
| Security code | `securityCode` |
| Pay | `pay` |
| Booking confirmed | `bookingConfirmed` |

## API requests and responses

The Java controller maps these operations under `/api/flights` in [`FlightController.java`](../../services/travel-ota/src/main/java/org/example/controller/FlightController.java#L16-L68). Each request uses JSON. No app token is required. The controller permits cross-origin requests.

| Step | Request | Relevant response fields |
| --- | --- | --- |
| Search | `POST /api/flights/search` with `fromCity`, `toCity`, `departureDate`, `tripType`, `cabinClass`, and `passengerInfo` | `flights[]` and `summary`; each flight has `flightId`, route, times, and `fareOptions[]`; each fare has `fareId`, `price`, `currency`, `cabinClass`, and fare details |
| Book | `POST /api/flights/book` with `flightId`, `fareId`, `passengers[]`, and `contactInfo` | `bookingId`, `status`, `flightInfo`, `passengers[]`, `paymentInfo`, `bookingDate`, and `confirmationNumber` |
| Pay | `POST /api/flights/payandissue` with `bookingId`, `paymentMethod`, `amount`, `currency`, and `paymentDetails` | `paymentId`, `status`, `bookingId`, `amount`, `currency`, `paymentMethod`, `paymentDate`, and `transactionId` |

The exact search and fare fields are in [`FlightSearchRequest.java`](../../services/travel-ota/src/main/java/org/example/model/FlightSearchRequest.java#L9-L40) and [`FlightSearchResponse.java`](../../services/travel-ota/src/main/java/org/example/model/FlightSearchResponse.java#L8-L71). Use the returned `flightId` and `fareId`. Do not construct IDs in the client.

[`BookingRequest.java`](../../services/travel-ota/src/main/java/org/example/model/BookingRequest.java#L9-L57) requires an adult passenger's type, first and last name, document type, document number, and nationality. The web booking form currently omits nationality. The mobile apps must send it. [`BookingResponse.java`](../../services/travel-ota/src/main/java/org/example/model/BookingResponse.java#L8-L51) supplies the booking and confirmation details.

[`PaymentRequest.java`](../../services/travel-ota/src/main/java/org/example/model/PaymentRequest.java#L11-L48) requires the booking ID, amount, currency, payment method, and card fields. The web app uses the booking response's `paymentInfo` for amount and currency. [`PaymentResponse.java`](../../services/travel-ota/src/main/java/org/example/model/PaymentResponse.java#L7-L19) returns the payment status. Show confirmation only after `status` is `SUCCESS`.

## Dates and fictional data

The web search form uses airport codes `LHR` and `CDG` for the requested route in [`index.html`](../ota-web/index.html#L156-L192). The API request fields are named `fromCity` and `toCity`, but these values are airport codes for this journey.

The server requires a departure date but does not reject past dates. Set the app's default to 14 days after the current date and let the user choose another future date. The backend smoke script computes a new date for every run.

Use fictional passenger details. The existing session-booking implementation uses nationality `US` and the sandbox card `4111111111111111`, expiry `12/28`, and CVV `123` in [`BookingSessionService.java`](../../services/travel-ota/src/main/java/org/example/booking/BookingSessionService.java#L496-L509) and [the card validation path](../../services/travel-ota/src/main/java/org/example/booking/BookingSessionService.java#L806-L822). The smoke script uses fictional names, a test passport number, `travel-demo@example.com`, and that sandbox card. Never enter a real card or identity number.

## Docker backend and simulator networking

Build the plain Java image from the repository root:

```sh
docker build -f docker/Dockerfile.java -t demo-ota:mobile-java .
```

Run one container for all four app targets:

```sh
docker run --rm --name demo-ota-mobile-java -p 18080:8080 demo-ota:mobile-java
```

The image builds the existing Java service from `services/travel-ota`, includes PostgreSQL and the Go sandbox, and uses `https://spair.softprobe.ai/ndc/v21.3` for upstream inventory. The Java source and service configuration stay unchanged. Nginx maps container port `8080` to Java port `8081`, and sends sandbox requests to port `8082`. See [`Dockerfile.java`](../../docker/Dockerfile.java#L1-L40), [`nginx.conf.template`](../../docker/nginx.conf.template#L32-L45), and [`FlightService.java`](../../services/travel-ota/src/main/java/org/example/service/FlightService.java#L29-L110).

Use the same container for every app run. Point Android emulators at `http://10.0.2.2:18080`. Point the iOS Simulator at `http://127.0.0.1:18080`. Physical devices need the Mac's reachable LAN address and a matching app network setting.

`GET /healthz` returns a static Nginx response, so it does not prove that the Java API is ready. Run the real API smoke check after the container starts:

```sh
node scripts/mobile-backend-smoke.mjs --base-url http://127.0.0.1:18080
```

The script searches, selects a returned fare, books, and pays through the real Java API. It exits with an error if the response has no matching selectable flight, lacks a booking ID or confirmation number, or payment does not return `SUCCESS`.

The script retries only the read-only search request when the Java endpoint is still starting. It never repeats a booking or payment request.

The hosted demo inventory returned 10 rows for both the expected LHR-CDG query and an unsupported XXX-YYY route/date probe. Treat those as provider response counts, not proof that every row is bookable inventory. Because the current provider did not return an empty list for these probes, the empty-results UI can be source-reviewed but was not induced in the live run.

Stop the container with `Ctrl+C`. The `--rm` option removes its local PostgreSQL state. Starting a new container copies the clean database seed again. The sandbox delivery list is in memory and can be read or cleared at `/__sandbox/deliveries` while the container runs. See [`entrypoint.sh`](../../docker/entrypoint.sh#L27-L65) and [`main.go`](../../services/ota-sandbox/main.go#L257-L267).

The native Android app uses Android Studio, the Android SDK, an emulator, and the checked-in Gradle wrapper. The native iOS app uses Xcode and the iOS Simulator. React Native uses Node.js and the Android or iOS build tools. Android Emulator maps the host to `10.0.2.2`; iOS Simulator reaches the host at `127.0.0.1`. Local HTTP access is limited to these development apps. Physical-device networking needs a reachable Mac LAN address and a matching local-network setting.

## Failure behavior

Search and booking return JSON errors on `400` responses. Payment can return `400` with an empty body. Keep the current screen and show a retry message when any request fails. If search succeeds with no flights, show the empty-results message and allow a new date. Do not substitute a fixed flight, fare, booking, or confirmation.
