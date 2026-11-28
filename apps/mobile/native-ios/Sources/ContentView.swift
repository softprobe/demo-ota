import SwiftUI

private enum TravelPalette {
    static let navy = Color(red: 0.08, green: 0.18, blue: 0.31)
    static let blue = Color(red: 0.16, green: 0.39, blue: 0.63)
    static let paleBlue = Color(red: 0.91, green: 0.95, blue: 0.98)
    static let ink = Color(red: 0.12, green: 0.16, blue: 0.21)
    static let muted = Color(red: 0.40, green: 0.45, blue: 0.51)
    static let line = Color(red: 0.89, green: 0.91, blue: 0.94)
    static let success = Color(red: 0.10, green: 0.45, blue: 0.32)
}

struct ContentView: View {
    @StateObject private var model = BookingModel()

    var body: some View {
        ZStack {
            Color(uiColor: .systemGroupedBackground)
                .ignoresSafeArea()

            ScrollView {
                VStack(alignment: .leading, spacing: 22) {
                    brandHeader
                    currentScreen
                }
                .padding(.horizontal, 20)
                .padding(.top, 16)
                .padding(.bottom, 32)
                .frame(maxWidth: 560)
                .frame(maxWidth: .infinity)
            }
        }
        .preferredColorScheme(.light)
    }

    private var brandHeader: some View {
        HStack(spacing: 12) {
            Image(systemName: "airplane")
                .font(.system(size: 17, weight: .bold))
                .foregroundStyle(.white)
                .frame(width: 42, height: 42)
                .background(TravelPalette.navy, in: RoundedRectangle(cornerRadius: 14))

            VStack(alignment: .leading, spacing: 2) {
                Text("TRAVEL OTA")
                    .font(.system(size: 12, weight: .bold, design: .rounded))
                    .tracking(1.4)
                    .foregroundStyle(TravelPalette.blue)
                Text("Flight booking demo")
                    .font(.system(size: 16, weight: .semibold, design: .rounded))
                    .foregroundStyle(TravelPalette.ink)
            }

            Spacer()

            Text("LIVE")
                .font(.system(size: 10, weight: .bold, design: .rounded))
                .tracking(1)
                .foregroundStyle(TravelPalette.success)
                .padding(.horizontal, 10)
                .padding(.vertical, 6)
                .background(TravelPalette.success.opacity(0.1), in: Capsule())
                .accessibilityLabel("Live flight search")
        }
    }

    @ViewBuilder
    private var currentScreen: some View {
        switch model.screen {
        case .search:
            searchScreen(isSearching: false)
        case .searching:
            searchScreen(isSearching: true)
        case .results:
            resultsScreen
        case .noResults:
            emptyResultsScreen
        case .fares:
            fareScreen
        case .traveler, .booking:
            travelerScreen(isBooking: model.screen == .booking)
        case .payment, .paying:
            paymentScreen(isPaying: model.screen == .paying)
        case .confirmation:
            confirmationScreen
        }
    }

    private func searchScreen(isSearching: Bool) -> some View {
        VStack(alignment: .leading, spacing: 20) {
            ScreenHeading(
                eyebrow: "YOUR NEXT TRIP",
                title: "Find a flight to Paris",
                subtitle: "Search real demo inventory and book a test journey."
            )

            VStack(spacing: 0) {
                RouteStop(title: "Origin", city: "London Heathrow", code: "LHR")
                    .accessibilityIdentifier("origin")
                Rectangle()
                    .fill(TravelPalette.line)
                    .frame(height: 1)
                    .padding(.leading, 18)
                RouteStop(title: "Destination", city: "Paris Charles de Gaulle", code: "CDG")
                    .accessibilityIdentifier("destination")
            }
            .padding(.horizontal, 16)
            .background(.white, in: RoundedRectangle(cornerRadius: 20))
            .overlay(RoundedRectangle(cornerRadius: 20).stroke(TravelPalette.line, lineWidth: 1))

            VStack(alignment: .leading, spacing: 12) {
                Text("Departure date")
                    .font(.system(size: 13, weight: .semibold, design: .rounded))
                    .foregroundStyle(TravelPalette.muted)

                DatePicker(
                    "Departure date",
                    selection: $model.departureDate,
                    in: model.minimumDepartureDate...,
                    displayedComponents: .date
                )
                .datePickerStyle(.compact)
                .tint(TravelPalette.blue)
                .accessibilityLabel("Departure date")
                .accessibilityIdentifier("departureDate")
            }
            .padding(16)
            .background(.white, in: RoundedRectangle(cornerRadius: 18))
            .overlay(RoundedRectangle(cornerRadius: 18).stroke(TravelPalette.line, lineWidth: 1))

            if let message = model.errorMessage {
                ErrorBanner(message: message)
            }

            Button {
                Task { await model.search() }
            } label: {
                HStack(spacing: 10) {
                    if isSearching {
                        ProgressView().tint(.white)
                    } else {
                        Image(systemName: "magnifyingglass")
                    }
                    Text(isSearching ? "Searching flights…" : "Search flights")
                }
                .font(.system(size: 16, weight: .semibold, design: .rounded))
                .foregroundStyle(.white)
                .frame(maxWidth: .infinity)
                .frame(height: 54)
                .background(TravelPalette.navy, in: RoundedRectangle(cornerRadius: 16))
            }
            .disabled(isSearching)
            .accessibilityLabel("Search flights")
            .accessibilityIdentifier("searchFlights")

            Text("Fictional traveler details and a sandbox card are ready for this demo.")
                .font(.system(size: 12, weight: .medium, design: .rounded))
                .foregroundStyle(TravelPalette.muted)
                .frame(maxWidth: .infinity, alignment: .center)
        }
    }

    private var resultsScreen: some View {
        VStack(alignment: .leading, spacing: 18) {
            Button("Edit search") { model.returnToSearch() }
                .font(.system(size: 14, weight: .semibold, design: .rounded))
                .foregroundStyle(TravelPalette.blue)

            ScreenHeading(
                eyebrow: "LHR  →  CDG  ·  \(model.formattedDepartureDate)",
                title: "Available flights",
                subtitle: "Choose a flight to compare its fares."
            )
            .accessibilityIdentifier("availableFlights")

            if let message = model.errorMessage {
                ErrorBanner(message: message)
            }

            ForEach(model.flights) { flight in
                flightCard(flight)
            }
        }
    }

    private var emptyResultsScreen: some View {
        VStack(alignment: .leading, spacing: 18) {
            ScreenHeading(
                eyebrow: "NO MATCHES",
                title: "No flights found",
                subtitle: "Try another future date to search the live demo inventory."
            )

            EmptyStateCard(
                symbol: "airplane.circle",
                title: "No selectable flights",
                detail: "The service returned an empty flight list for this date."
            )

            Button("Choose another date") { model.returnToSearch() }
                .buttonStyle(PrimaryButtonStyle())
                .accessibilityIdentifier("searchFlights")
        }
    }

    private var fareScreen: some View {
        VStack(alignment: .leading, spacing: 18) {
            Button("Back to flights") { model.returnToResults() }
                .font(.system(size: 14, weight: .semibold, design: .rounded))
                .foregroundStyle(TravelPalette.blue)

            ScreenHeading(
                eyebrow: selectedRoute,
                title: "Choose fare",
                subtitle: "Compare the returned fare options for this flight."
            )

            if let flight = model.selectedFlight {
                FlightSummaryCard(flight: flight)
                ForEach(flight.fareOptions) { fare in
                    VStack(alignment: .leading, spacing: 12) {
                        HStack(alignment: .firstTextBaseline) {
                            VStack(alignment: .leading, spacing: 4) {
                                Text(fare.fareBrand ?? "Standard fare")
                                    .font(.system(size: 17, weight: .bold, design: .rounded))
                                    .foregroundStyle(TravelPalette.ink)
                                if let description = fare.description, !description.isEmpty {
                                    Text(description)
                                        .font(.system(size: 13, design: .rounded))
                                        .foregroundStyle(TravelPalette.muted)
                                }
                            }
                            Spacer(minLength: 12)
                            Text(money(fare.price, currency: fare.currency))
                                .font(.system(size: 19, weight: .bold, design: .rounded))
                                .foregroundStyle(TravelPalette.navy)
                        }

                        Button {
                            model.selectFare(fare)
                        } label: {
                            Label("Choose fare", systemImage: "arrow.right")
                        }
                        .buttonStyle(PrimaryButtonStyle())
                        .accessibilityLabel("Choose fare")
                        .accessibilityIdentifier("chooseFare")
                    }
                    .padding(18)
                    .background(.white, in: RoundedRectangle(cornerRadius: 18))
                    .overlay(RoundedRectangle(cornerRadius: 18).stroke(TravelPalette.line, lineWidth: 1))
                }
            }

            if let message = model.errorMessage {
                ErrorBanner(message: message)
            }
        }
    }

    private func travelerScreen(isBooking: Bool) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            Button("Back to fares") { model.returnToFares() }
                .font(.system(size: 14, weight: .semibold, design: .rounded))
                .foregroundStyle(TravelPalette.blue)

            ScreenHeading(
                eyebrow: selectedRoute,
                title: "Traveler details",
                subtitle: "Use fictional details for this demo booking."
            )

            if let flight = model.selectedFlight, let fare = model.selectedFare {
                SelectionSummaryCard(flight: flight, fare: fare)
            }

            VStack(spacing: 12) {
                FormField(label: "First name", text: $model.firstName, identifier: "firstName")
                FormField(label: "Last name", text: $model.lastName, identifier: "lastName")
                FormField(label: "Passport number", text: $model.passportNumber, identifier: "passportNumber")
                FormField(label: "Nationality", text: $model.nationality, identifier: "nationality")
                    .textInputAutocapitalization(.characters)
                FormField(label: "Email", text: $model.email, identifier: "email")
                    .keyboardType(.emailAddress)
                    .textInputAutocapitalization(.never)
                FormField(label: "Phone", text: $model.phone, identifier: "phone")
                    .keyboardType(.phonePad)
            }

            if let message = model.errorMessage {
                ErrorBanner(message: message)
            }

            Button {
                Task { await model.book() }
            } label: {
                HStack(spacing: 10) {
                    if isBooking {
                        ProgressView().tint(.white)
                    }
                    Text(isBooking ? "Creating booking…" : "Continue to payment")
                }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(isBooking)
            .accessibilityLabel("Continue to payment")
            .accessibilityIdentifier("continueToPayment")
        }
    }

    private func paymentScreen(isPaying: Bool) -> some View {
        VStack(alignment: .leading, spacing: 18) {
            ScreenHeading(
                eyebrow: "SANDBOX PAYMENT",
                title: "Complete your booking",
                subtitle: "This demo sends the documented test card to the payment sandbox."
            )

            if let booking = model.booking, let paymentInfo = booking.paymentInfo,
               let amount = paymentInfo.amount, let currency = paymentInfo.currency {
                VStack(alignment: .leading, spacing: 12) {
                    Text("Amount due")
                        .font(.system(size: 13, weight: .medium, design: .rounded))
                        .foregroundStyle(TravelPalette.muted)
                    Text(money(amount, currency: currency))
                        .font(.system(size: 28, weight: .bold, design: .rounded))
                        .foregroundStyle(TravelPalette.navy)
                    Text("Booking \(booking.bookingId)")
                        .font(.system(size: 12, weight: .medium, design: .monospaced))
                        .foregroundStyle(TravelPalette.muted)
                }
                .padding(18)
                .frame(maxWidth: .infinity, alignment: .leading)
                .background(TravelPalette.paleBlue, in: RoundedRectangle(cornerRadius: 18))
            }

            VStack(spacing: 12) {
                FormField(label: "Card number", text: $model.cardNumber, identifier: "cardNumber")
                    .keyboardType(.numberPad)
                FormField(label: "Name on card", text: $model.nameOnCard, identifier: "nameOnCard")
                    .textInputAutocapitalization(.characters)
                FormField(label: "Expiry date", text: $model.expiryDate, identifier: "expiryDate")
                FormField(label: "Security code", text: $model.securityCode, identifier: "securityCode")
                    .keyboardType(.numberPad)
            }

            Text("Sandbox card: 4111 1111 1111 1111 · 12/28 · CVV 123")
                .font(.system(size: 12, weight: .medium, design: .rounded))
                .foregroundStyle(TravelPalette.muted)

            if let message = model.errorMessage {
                ErrorBanner(message: message)
            }

            Button {
                Task { await model.pay() }
            } label: {
                HStack(spacing: 10) {
                    if isPaying {
                        ProgressView().tint(.white)
                    }
                    Text(isPaying ? "Processing payment…" : "Pay")
                }
            }
            .buttonStyle(PrimaryButtonStyle())
            .disabled(isPaying)
            .accessibilityLabel("Pay")
            .accessibilityIdentifier("pay")
        }
    }

    private var confirmationScreen: some View {
        VStack(alignment: .leading, spacing: 18) {
            VStack(alignment: .leading, spacing: 12) {
                Image(systemName: "checkmark.seal.fill")
                    .font(.system(size: 40))
                    .foregroundStyle(TravelPalette.success)

                Text("Booking confirmed")
                    .font(.system(size: 29, weight: .bold, design: .rounded))
                    .foregroundStyle(TravelPalette.navy)
                    .accessibilityLabel("Booking confirmed")
                    .accessibilityIdentifier("bookingConfirmed")

                Text("Your London to Paris demo booking is ready.")
                    .font(.system(size: 15, design: .rounded))
                    .foregroundStyle(TravelPalette.muted)
            }
            .padding(22)
            .frame(maxWidth: .infinity, alignment: .leading)
            .background(.white, in: RoundedRectangle(cornerRadius: 22))
            .overlay(RoundedRectangle(cornerRadius: 22).stroke(TravelPalette.line, lineWidth: 1))

            if let booking = model.booking, let payment = model.payment {
                VStack(alignment: .leading, spacing: 0) {
                    ConfirmationRow(label: "Confirmation number", value: booking.confirmationNumber ?? "Unavailable")
                    Divider().overlay(TravelPalette.line)
                    ConfirmationRow(label: "Booking ID", value: booking.bookingId)
                    Divider().overlay(TravelPalette.line)
                    ConfirmationRow(label: "Route", value: "LHR  →  CDG")
                    Divider().overlay(TravelPalette.line)
                    ConfirmationRow(label: "Traveler", value: "\(model.firstName) \(model.lastName)")
                    Divider().overlay(TravelPalette.line)
                    ConfirmationRow(label: "Departure", value: model.formattedDepartureDate)
                    Divider().overlay(TravelPalette.line)
                    ConfirmationRow(
                        label: "Payment",
                        value: "\(payment.status) · \(money(payment.amount ?? 0, currency: payment.currency ?? "USD"))"
                    )
                }
                .padding(.horizontal, 18)
                .background(.white, in: RoundedRectangle(cornerRadius: 20))
                .overlay(RoundedRectangle(cornerRadius: 20).stroke(TravelPalette.line, lineWidth: 1))
            }

            Button("Start another booking") { model.returnToSearch() }
                .buttonStyle(PrimaryButtonStyle())
                .accessibilityIdentifier("newSearch")
        }
    }

    private func flightCard(_ flight: FlightOption) -> some View {
        VStack(alignment: .leading, spacing: 16) {
            HStack(alignment: .top) {
                VStack(alignment: .leading, spacing: 3) {
                    Text(flight.airlineName ?? flight.airlineCode ?? "Demo airline")
                        .font(.system(size: 16, weight: .bold, design: .rounded))
                        .foregroundStyle(TravelPalette.ink)
                    Text(flight.flightNumber ?? "Flight details")
                        .font(.system(size: 12, weight: .medium, design: .rounded))
                        .foregroundStyle(TravelPalette.muted)
                }
                Spacer()
                Text(flight.durationMinutes.map(durationLabel) ?? "Scheduled flight")
                    .font(.system(size: 12, weight: .semibold, design: .rounded))
                    .foregroundStyle(TravelPalette.blue)
                    .padding(.horizontal, 10)
                    .padding(.vertical, 6)
                    .background(TravelPalette.paleBlue, in: Capsule())
            }

            HStack(alignment: .center, spacing: 10) {
                FlightTime(code: flight.departureAirport ?? "LHR", time: timeLabel(flight.departureTime))
                Image(systemName: "arrow.right")
                    .font(.system(size: 13, weight: .semibold))
                    .foregroundStyle(TravelPalette.muted)
                    .frame(maxWidth: .infinity)
                FlightTime(code: flight.arrivalAirport ?? "CDG", time: timeLabel(flight.arrivalTime), alignment: .trailing)
            }

            HStack {
                Text("\(flight.fareOptions.count) available fares")
                    .font(.system(size: 12, weight: .medium, design: .rounded))
                    .foregroundStyle(TravelPalette.muted)
                Spacer()
                Button {
                    model.selectFlight(flight)
                } label: {
                    Label("Select flight", systemImage: "arrow.right")
                        .font(.system(size: 14, weight: .semibold, design: .rounded))
                }
                .foregroundStyle(TravelPalette.blue)
                .accessibilityLabel("Select flight")
                .accessibilityIdentifier("selectFlight")
            }
        }
        .padding(18)
        .background(.white, in: RoundedRectangle(cornerRadius: 20))
        .overlay(RoundedRectangle(cornerRadius: 20).stroke(TravelPalette.line, lineWidth: 1))
    }

    private var selectedRoute: String {
        guard let flight = model.selectedFlight else { return "LHR  →  CDG" }
        return "\(flight.departureAirport ?? "LHR")  →  \(flight.arrivalAirport ?? "CDG")"
    }

    private func timeLabel(_ value: String?) -> String {
        guard let value, let separator = value.firstIndex(of: "T") else { return "Time TBD" }
        return String(value[value.index(after: separator)...].prefix(5))
    }

    private func durationLabel(_ minutes: Int) -> String {
        "\(minutes / 60)h \(minutes % 60)m"
    }

    private func money(_ amount: Decimal, currency: String) -> String {
        amount.formatted(.currency(code: currency))
    }
}

private struct ScreenHeading: View {
    let eyebrow: String
    let title: String
    let subtitle: String

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text(eyebrow.uppercased())
                .font(.system(size: 11, weight: .bold, design: .rounded))
                .tracking(1.2)
                .foregroundStyle(TravelPalette.blue)

            Text(title)
                .font(.system(size: 29, weight: .bold, design: .rounded))
                .foregroundStyle(TravelPalette.navy)

            Text(subtitle)
                .font(.system(size: 14, design: .rounded))
                .foregroundStyle(TravelPalette.muted)
                .fixedSize(horizontal: false, vertical: true)
        }
    }
}

private struct RouteStop: View {
    let title: String
    let city: String
    let code: String

    var body: some View {
        HStack(spacing: 14) {
            Image(systemName: title == "Origin" ? "airplane.departure" : "airplane.arrival")
                .font(.system(size: 17, weight: .semibold))
                .foregroundStyle(TravelPalette.blue)
                .frame(width: 40, height: 40)
                .background(TravelPalette.paleBlue, in: RoundedRectangle(cornerRadius: 13))

            VStack(alignment: .leading, spacing: 3) {
                Text(title)
                    .font(.system(size: 12, weight: .medium, design: .rounded))
                    .foregroundStyle(TravelPalette.muted)
                Text(city)
                    .font(.system(size: 16, weight: .semibold, design: .rounded))
                    .foregroundStyle(TravelPalette.ink)
            }

            Spacer()

            Text(code)
                .font(.system(size: 15, weight: .bold, design: .rounded))
                .foregroundStyle(TravelPalette.navy)
        }
        .padding(.vertical, 14)
        .accessibilityElement(children: .combine)
        .accessibilityLabel("\(title), \(city), \(code)")
    }
}

private struct FlightTime: View {
    let code: String
    let time: String
    var alignment: HorizontalAlignment = .leading

    var body: some View {
        VStack(alignment: alignment, spacing: 3) {
            Text(time)
                .font(.system(size: 20, weight: .bold, design: .rounded))
                .foregroundStyle(TravelPalette.navy)
            Text(code)
                .font(.system(size: 12, weight: .semibold, design: .rounded))
                .foregroundStyle(TravelPalette.muted)
        }
    }
}

private struct FlightSummaryCard: View {
    let flight: FlightOption

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Text(flight.flightNumber ?? "Selected flight")
                    .font(.system(size: 16, weight: .bold, design: .rounded))
                    .foregroundStyle(TravelPalette.ink)
                Text("\(flight.departureAirport ?? "LHR")  →  \(flight.arrivalAirport ?? "CDG")")
                    .font(.system(size: 13, weight: .medium, design: .rounded))
                    .foregroundStyle(TravelPalette.muted)
            }
            Spacer()
            Image(systemName: "checkmark.circle.fill")
                .font(.system(size: 22))
                .foregroundStyle(TravelPalette.success)
        }
        .padding(16)
        .background(TravelPalette.paleBlue, in: RoundedRectangle(cornerRadius: 16))
    }
}

private struct SelectionSummaryCard: View {
    let flight: FlightOption
    let fare: FareOption

    var body: some View {
        HStack {
            VStack(alignment: .leading, spacing: 4) {
                Text("\(flight.flightNumber ?? "Flight") · \(fare.fareBrand ?? "Fare")")
                    .font(.system(size: 15, weight: .semibold, design: .rounded))
                    .foregroundStyle(TravelPalette.ink)
                Text("\(flight.departureAirport ?? "LHR")  →  \(flight.arrivalAirport ?? "CDG")")
                    .font(.system(size: 12, design: .rounded))
                    .foregroundStyle(TravelPalette.muted)
            }
            Spacer()
            Text(fare.price.formatted(.currency(code: fare.currency)))
                .font(.system(size: 15, weight: .bold, design: .rounded))
                .foregroundStyle(TravelPalette.navy)
        }
        .padding(16)
        .background(TravelPalette.paleBlue, in: RoundedRectangle(cornerRadius: 16))
    }
}

private struct FormField: View {
    let label: String
    @Binding var text: String
    let identifier: String

    var body: some View {
        TextField(label, text: $text)
            .font(.system(size: 15, design: .rounded))
            .padding(.horizontal, 14)
            .frame(height: 50)
            .background(.white, in: RoundedRectangle(cornerRadius: 14))
            .overlay(RoundedRectangle(cornerRadius: 14).stroke(TravelPalette.line, lineWidth: 1))
            .accessibilityLabel(label)
            .accessibilityIdentifier(identifier)
    }
}

private struct ErrorBanner: View {
    let message: String

    var body: some View {
        Label(message, systemImage: "exclamationmark.circle.fill")
            .font(.system(size: 13, weight: .medium, design: .rounded))
            .foregroundStyle(Color(red: 0.64, green: 0.19, blue: 0.16))
            .frame(maxWidth: .infinity, alignment: .leading)
            .padding(14)
            .background(Color(red: 1, green: 0.94, blue: 0.92), in: RoundedRectangle(cornerRadius: 14))
            .accessibilityElement(children: .combine)
            .accessibilityAddTraits(.isStaticText)
    }
}

private struct EmptyStateCard: View {
    let symbol: String
    let title: String
    let detail: String

    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Image(systemName: symbol)
                .font(.system(size: 34))
                .foregroundStyle(TravelPalette.blue)
            Text(title)
                .font(.system(size: 18, weight: .bold, design: .rounded))
                .foregroundStyle(TravelPalette.navy)
            Text(detail)
                .font(.system(size: 14, design: .rounded))
                .foregroundStyle(TravelPalette.muted)
        }
        .frame(maxWidth: .infinity, alignment: .leading)
        .padding(20)
        .background(.white, in: RoundedRectangle(cornerRadius: 18))
        .overlay(RoundedRectangle(cornerRadius: 18).stroke(TravelPalette.line, lineWidth: 1))
    }
}

private struct ConfirmationRow: View {
    let label: String
    let value: String

    var body: some View {
        HStack(alignment: .top, spacing: 18) {
            Text(label)
                .font(.system(size: 13, weight: .medium, design: .rounded))
                .foregroundStyle(TravelPalette.muted)
            Spacer(minLength: 8)
            Text(value)
                .font(.system(size: 13, weight: .semibold, design: .rounded))
                .foregroundStyle(TravelPalette.ink)
                .multilineTextAlignment(.trailing)
                .textSelection(.enabled)
        }
        .padding(.vertical, 14)
    }
}

private struct PrimaryButtonStyle: ButtonStyle {
    func makeBody(configuration: Configuration) -> some View {
        configuration.label
            .font(.system(size: 15, weight: .semibold, design: .rounded))
            .foregroundStyle(.white)
            .frame(maxWidth: .infinity)
            .frame(minHeight: 52)
            .background(TravelPalette.navy.opacity(configuration.isPressed ? 0.84 : 1), in: RoundedRectangle(cornerRadius: 16))
            .scaleEffect(configuration.isPressed ? 0.99 : 1)
    }
}
