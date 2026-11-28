import Foundation

struct PassengerCounts: Encodable {
    let adults: Int
    let children: Int
    let infants: Int
}

struct FlightSearchRequest: Encodable {
    let fromCity: String
    let toCity: String
    let departureDate: String
    let tripType: String
    let cabinClass: String
    let passengerInfo: PassengerCounts
}

struct FlightSearchResponse: Decodable {
    let flights: [FlightOption]
}

struct FlightOption: Decodable, Identifiable {
    let flightId: String
    let airlineName: String?
    let airlineCode: String?
    let flightNumber: String?
    let departureAirport: String?
    let departureCity: String?
    let departureTime: String?
    let arrivalAirport: String?
    let arrivalCity: String?
    let arrivalTime: String?
    let durationMinutes: Int?
    let fareOptions: [FareOption]

    var id: String { flightId }
}

struct FareOption: Decodable, Identifiable {
    let fareId: String
    let providerName: String?
    let price: Decimal
    let currency: String
    let cabinClass: String?
    let fareBrand: String?
    let description: String?

    var id: String { fareId }
}

struct BookingRequest: Encodable {
    let flightId: String
    let fareId: String
    let passengers: [Traveler]
    let contactInfo: ContactInfo
}

struct Traveler: Encodable {
    let passengerType: String
    let firstName: String
    let lastName: String
    let documentType: String
    let documentNumber: String
    let nationality: String
}

struct ContactInfo: Encodable {
    let phone: String
    let email: String
    let address: String
}

struct BookingResponse: Decodable {
    let bookingId: String
    let status: String
    let flightInfo: BookedFlightInfo?
    let paymentInfo: BookingPaymentInfo?
    let confirmationNumber: String?
}

struct BookedFlightInfo: Decodable {
    let flightNumber: String?
    let departureAirport: String?
    let arrivalAirport: String?
    let departureTime: String?
    let arrivalTime: String?
}

struct BookingPaymentInfo: Decodable {
    let amount: Decimal?
    let currency: String?
}

struct PaymentDetails: Encodable {
    let cardNumber: String
    let cardHolderName: String
    let expiryDate: String
    let cvv: String
    let billingAddress: String
    let billingCity: String
    let billingCountry: String
    let billingPostalCode: String
}

struct PaymentRequest: Encodable {
    let bookingId: String
    let paymentMethod: String
    let amount: Decimal
    let currency: String
    let paymentDetails: PaymentDetails
}

struct PaymentResponse: Decodable {
    let paymentId: String?
    let status: String
    let bookingId: String
    let amount: Decimal?
    let currency: String?
    let paymentMethod: String?
    let transactionId: String?
}

struct ServiceErrorResponse: Decodable {
    let error: String?
    let message: String?
}
