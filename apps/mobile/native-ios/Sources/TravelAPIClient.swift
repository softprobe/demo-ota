import Foundation

enum TravelAPIError: LocalizedError {
    case invalidResponse
    case httpStatus(Int, String)
    case invalidBooking
    case invalidPayment

    var errorDescription: String? {
        switch self {
        case .invalidResponse:
            return "The Travel OTA service returned an invalid response. Try again."
        case let .httpStatus(status, message):
            return "Request failed (HTTP \(status)). \(message)"
        case .invalidBooking:
            return "The booking response did not include a confirmation. Try again."
        case .invalidPayment:
            return "The payment was not successful. Check the sandbox card and try again."
        }
    }
}

struct TravelAPIClient {
    private let baseURL: URL
    private let session: URLSession
    private let encoder = JSONEncoder()
    private let decoder = JSONDecoder()

    init(session: URLSession = .shared) {
        let defaultURL = URL(string: "http://127.0.0.1:18080")!
        #if DEBUG
        baseURL = UserDefaults.standard.string(forKey: "API_BASE_URL").flatMap(URL.init(string:)) ?? defaultURL
        #else
        baseURL = defaultURL
        #endif
        self.session = session
    }

    func search(_ request: FlightSearchRequest) async throws -> FlightSearchResponse {
        try await post("/api/flights/search", body: request)
    }

    func book(_ request: BookingRequest) async throws -> BookingResponse {
        try await post("/api/flights/book", body: request)
    }

    func pay(_ request: PaymentRequest) async throws -> PaymentResponse {
        try await post("/api/flights/payandissue", body: request)
    }

    private func post<Body: Encodable, Response: Decodable>(
        _ path: String,
        body: Body
    ) async throws -> Response {
        var request = URLRequest(url: baseURL.appending(path: path))
        request.httpMethod = "POST"
        request.timeoutInterval = 90
        request.setValue("application/json", forHTTPHeaderField: "Content-Type")
        request.httpBody = try encoder.encode(body)

        let (data, response) = try await session.data(for: request)
        guard let response = response as? HTTPURLResponse else {
            throw TravelAPIError.invalidResponse
        }
        guard (200..<300).contains(response.statusCode) else {
            let error = try? decoder.decode(ServiceErrorResponse.self, from: data)
            let message = error?.message ?? error?.error ?? "Check the backend and try again."
            throw TravelAPIError.httpStatus(response.statusCode, message)
        }

        do {
            return try decoder.decode(Response.self, from: data)
        } catch {
            throw TravelAPIError.invalidResponse
        }
    }
}
