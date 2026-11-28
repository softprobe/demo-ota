import Combine
import Foundation

enum BookingScreen: Equatable {
    case search
    case searching
    case results
    case noResults
    case fares
    case traveler
    case booking
    case payment
    case paying
    case confirmation
}

@MainActor
final class BookingModel: ObservableObject {
    @Published private(set) var screen: BookingScreen = .search
    @Published private(set) var flights: [FlightOption] = []
    @Published private(set) var selectedFlight: FlightOption?
    @Published private(set) var selectedFare: FareOption?
    @Published private(set) var booking: BookingResponse?
    @Published private(set) var payment: PaymentResponse?
    @Published var departureDate = BookingModel.futureDepartureDate()
    @Published var firstName = "Alex"
    @Published var lastName = "Morgan"
    @Published var passportNumber = "TEST123456"
    @Published var nationality = "US"
    @Published var email = "travel-demo@example.com"
    @Published var phone = "+15550101000"
    @Published var cardNumber = "4111111111111111"
    @Published var nameOnCard = "ALEX MORGAN"
    @Published var expiryDate = "12/28"
    @Published var securityCode = "123"
    @Published private(set) var errorMessage: String?

    private let api = TravelAPIClient()

    var minimumDepartureDate: Date {
        Calendar.current.startOfDay(for: Date())
    }

    var formattedDepartureDate: String {
        Self.isoDate(departureDate)
    }

    func search() async {
        clearError()
        screen = .searching
        flights = []
        selectedFlight = nil
        selectedFare = nil
        booking = nil
        payment = nil

        do {
            let response = try await api.search(FlightSearchRequest(
                fromCity: "LHR",
                toCity: "CDG",
                departureDate: formattedDepartureDate,
                tripType: "ONE_WAY",
                cabinClass: "ECONOMY",
                passengerInfo: PassengerCounts(adults: 1, children: 0, infants: 0)
            ))
            flights = response.flights
            screen = flights.isEmpty ? .noResults : .results
        } catch {
            screen = .search
            errorMessage = error.localizedDescription
        }
    }

    func selectFlight(_ flight: FlightOption) {
        selectedFlight = flight
        selectedFare = nil
        clearError()
        screen = .fares
    }

    func selectFare(_ fare: FareOption) {
        selectedFare = fare
        clearError()
        screen = .traveler
    }

    func book() async {
        guard let selectedFlight, let selectedFare else {
            screen = .results
            errorMessage = "Select a flight and fare before you continue."
            return
        }
        guard hasValidTravelerDetails else {
            errorMessage = "Enter a first name, last name, passport number, nationality, email, and phone."
            return
        }

        clearError()
        screen = .booking
        let request = BookingRequest(
            flightId: selectedFlight.flightId,
            fareId: selectedFare.fareId,
            passengers: [Traveler(
                passengerType: "ADULT",
                firstName: firstName.trimmingCharacters(in: .whitespacesAndNewlines),
                lastName: lastName.trimmingCharacters(in: .whitespacesAndNewlines),
                documentType: "PASSPORT",
                documentNumber: passportNumber.trimmingCharacters(in: .whitespacesAndNewlines),
                nationality: nationality.trimmingCharacters(in: .whitespacesAndNewlines).uppercased()
            )],
            contactInfo: ContactInfo(
                phone: phone.trimmingCharacters(in: .whitespacesAndNewlines),
                email: email.trimmingCharacters(in: .whitespacesAndNewlines),
                address: "1 Demo Street, San Francisco, CA 94105"
            )
        )

        do {
            let result = try await api.book(request)
            guard !result.bookingId.isEmpty,
                  let confirmationNumber = result.confirmationNumber,
                  !confirmationNumber.isEmpty,
                  let amount = result.paymentInfo?.amount,
                  amount > 0,
                  let currency = result.paymentInfo?.currency,
                  !currency.isEmpty else {
                throw TravelAPIError.invalidBooking
            }
            booking = result
            screen = .payment
        } catch {
            screen = .traveler
            errorMessage = error.localizedDescription
        }
    }

    func pay() async {
        guard let booking,
              let amount = booking.paymentInfo?.amount,
              let currency = booking.paymentInfo?.currency else {
            screen = .traveler
            errorMessage = "The booking has no payment amount. Search again to create a new booking."
            return
        }
        guard !cardNumber.isEmpty,
              !nameOnCard.isEmpty,
              !expiryDate.isEmpty,
              !securityCode.isEmpty else {
            errorMessage = "Enter the sandbox card number, name, expiry date, and security code."
            return
        }

        clearError()
        screen = .paying
        let request = PaymentRequest(
            bookingId: booking.bookingId,
            paymentMethod: "CREDIT_CARD",
            amount: amount,
            currency: currency,
            paymentDetails: PaymentDetails(
                cardNumber: cardNumber.filter(\.isNumber),
                cardHolderName: nameOnCard.trimmingCharacters(in: .whitespacesAndNewlines),
                expiryDate: expiryDate,
                cvv: securityCode,
                billingAddress: "1 Demo Street",
                billingCity: "San Francisco",
                billingCountry: "US",
                billingPostalCode: "94105"
            )
        )

        do {
            let result = try await api.pay(request)
            guard result.status == "SUCCESS", result.bookingId == booking.bookingId else {
                throw TravelAPIError.invalidPayment
            }
            payment = result
            screen = .confirmation
        } catch {
            screen = .payment
            errorMessage = error.localizedDescription
        }
    }

    func returnToSearch() {
        clearError()
        screen = .search
        flights = []
        selectedFlight = nil
        selectedFare = nil
        booking = nil
        payment = nil
    }

    func returnToResults() {
        clearError()
        screen = .results
    }

    func returnToFares() {
        clearError()
        screen = .fares
    }

    private var hasValidTravelerDetails: Bool {
        !firstName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !lastName.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !passportNumber.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && !nationality.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
            && email.contains("@")
            && !phone.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty
    }

    private func clearError() {
        errorMessage = nil
    }

    private static func futureDepartureDate() -> Date {
        Calendar.current.date(byAdding: .day, value: 14, to: Date())
            ?? Date().addingTimeInterval(14 * 24 * 60 * 60)
    }

    private static func isoDate(_ date: Date) -> String {
        let parts = Calendar.current.dateComponents([.year, .month, .day], from: date)
        return String(format: "%04d-%02d-%02d", parts.year ?? 0, parts.month ?? 0, parts.day ?? 0)
    }
}
