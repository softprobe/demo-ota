package dev.demoota.android

import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import org.json.JSONArray
import org.json.JSONObject
import java.io.IOException
import java.math.BigDecimal
import java.net.HttpURLConnection
import java.net.URL

data class FlightSearchRequest(
    val fromCity: String,
    val toCity: String,
    val departureDate: String,
    val tripType: String,
    val cabinClass: String,
    val passengerInfo: PassengerCount,
) {
    fun toJson() = JSONObject()
        .put("fromCity", fromCity)
        .put("toCity", toCity)
        .put("departureDate", departureDate)
        .put("tripType", tripType)
        .put("cabinClass", cabinClass)
        .put("passengerInfo", JSONObject()
            .put("adults", passengerInfo.adults)
            .put("children", passengerInfo.children)
            .put("infants", passengerInfo.infants))
}

data class PassengerCount(val adults: Int = 1, val children: Int = 0, val infants: Int = 0)

data class FlightOption(
    val flightId: String,
    val flightNumber: String,
    val airlineName: String,
    val departureAirport: String,
    val departureTime: String,
    val arrivalAirport: String,
    val arrivalTime: String,
    val durationMinutes: Int,
    val fareOptions: List<FareOption>,
)

data class FareOption(
    val fareId: String,
    val price: BigDecimal,
    val currency: String,
    val cabinClass: String,
    val fareBrand: String,
    val description: String,
)

data class Passenger(
    val passengerType: String,
    val firstName: String,
    val lastName: String,
    val documentType: String,
    val documentNumber: String,
    val nationality: String,
) {
    fun toJson() = JSONObject()
        .put("passengerType", passengerType)
        .put("firstName", firstName)
        .put("lastName", lastName)
        .put("documentType", documentType)
        .put("documentNumber", documentNumber)
        .put("nationality", nationality)
}

data class ContactInfo(val phone: String, val email: String, val address: String) {
    fun toJson() = JSONObject()
        .put("phone", phone)
        .put("email", email)
        .put("address", address)
}

data class BookingRequest(
    val flightId: String,
    val fareId: String,
    val passengers: List<Passenger>,
    val contactInfo: ContactInfo,
) {
    fun toJson() = JSONObject()
        .put("flightId", flightId)
        .put("fareId", fareId)
        .put("passengers", JSONArray().apply { passengers.forEach { put(it.toJson()) } })
        .put("contactInfo", contactInfo.toJson())
}

data class BookingPaymentInfo(val amount: BigDecimal, val currency: String, val paymentStatus: String)

data class BookingResponse(
    val bookingId: String,
    val status: String,
    val confirmationNumber: String,
    val paymentInfo: BookingPaymentInfo,
)

data class PaymentDetails(
    val cardNumber: String,
    val cardHolderName: String,
    val expiryDate: String,
    val cvv: String,
) {
    fun toJson() = JSONObject()
        .put("cardNumber", cardNumber)
        .put("cardHolderName", cardHolderName)
        .put("expiryDate", expiryDate)
        .put("cvv", cvv)
        .put("billingAddress", "1 Demo Street")
        .put("billingCity", "San Francisco")
        .put("billingCountry", "US")
        .put("billingPostalCode", "94105")
}

data class PaymentRequest(
    val bookingId: String,
    val paymentMethod: String,
    val amount: BigDecimal,
    val currency: String,
    val paymentDetails: PaymentDetails,
) {
    fun toJson() = JSONObject()
        .put("bookingId", bookingId)
        .put("paymentMethod", paymentMethod)
        .put("amount", amount)
        .put("currency", currency)
        .put("paymentDetails", paymentDetails.toJson())
}

data class PaymentResponse(
    val paymentId: String,
    val status: String,
    val bookingId: String,
    val amount: BigDecimal,
    val currency: String,
    val transactionId: String,
)

class TravelApi(private val baseUrl: String) {
    suspend fun searchFlights(request: FlightSearchRequest): List<FlightOption> = withContext(Dispatchers.IO) {
        val response = post("/api/flights/search", request.toJson())
        val flights = response.optJSONArray("flights") ?: throw IOException("Search response did not include flights.")
        (0 until flights.length()).map { index -> flights.getJSONObject(index).toFlightOption() }
    }

    suspend fun bookFlight(request: BookingRequest): BookingResponse = withContext(Dispatchers.IO) {
        post("/api/flights/book", request.toJson()).toBookingResponse()
    }

    suspend fun payAndIssue(request: PaymentRequest): PaymentResponse = withContext(Dispatchers.IO) {
        post("/api/flights/payandissue", request.toJson()).toPaymentResponse()
    }

    private fun post(path: String, body: JSONObject): JSONObject {
        val connection = URL("$baseUrl$path").openConnection() as HttpURLConnection
        connection.requestMethod = "POST"
        connection.connectTimeout = 20_000
        connection.readTimeout = 90_000
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        try {
            connection.outputStream.bufferedWriter().use { it.write(body.toString()) }
            val status = connection.responseCode
            val stream = if (status in 200..299) connection.inputStream else connection.errorStream
            val responseBody = stream?.bufferedReader()?.use { it.readText() }.orEmpty()
            if (status !in 200..299) {
                val message = runCatching { JSONObject(responseBody).optString("message") }.getOrNull()
                    ?.takeIf { it.isNotBlank() }
                    ?: "Request failed with HTTP $status."
                throw IOException(message)
            }
            return runCatching { JSONObject(responseBody) }
                .getOrElse { throw IOException("The server returned an invalid response.") }
        } finally {
            connection.disconnect()
        }
    }

    private fun JSONObject.toFlightOption(): FlightOption {
        val fares = optJSONArray("fareOptions") ?: JSONArray()
        return FlightOption(
            flightId = requiredString("flightId"),
            flightNumber = requiredString("flightNumber"),
            airlineName = optString("airlineName").orEmpty(),
            departureAirport = requiredString("departureAirport"),
            departureTime = requiredString("departureTime"),
            arrivalAirport = requiredString("arrivalAirport"),
            arrivalTime = requiredString("arrivalTime"),
            durationMinutes = optInt("durationMinutes"),
            fareOptions = (0 until fares.length()).map { fares.getJSONObject(it).toFareOption() },
        )
    }

    private fun JSONObject.toFareOption() = FareOption(
        fareId = requiredString("fareId"),
        price = BigDecimal.valueOf(getDouble("price")),
        currency = requiredString("currency"),
        cabinClass = optString("cabinClass").orEmpty(),
        fareBrand = optString("fareBrand").orEmpty(),
        description = optString("description").orEmpty(),
    )

    private fun JSONObject.toBookingResponse(): BookingResponse {
        val payment = optJSONObject("paymentInfo") ?: throw IOException("Booking response did not include payment details.")
        return BookingResponse(
            bookingId = requiredString("bookingId"),
            status = requiredString("status"),
            confirmationNumber = requiredString("confirmationNumber"),
            paymentInfo = BookingPaymentInfo(
                amount = BigDecimal.valueOf(payment.getDouble("amount")),
                currency = payment.requiredString("currency"),
                paymentStatus = payment.optString("paymentStatus").orEmpty(),
            ),
        )
    }

    private fun JSONObject.toPaymentResponse() = PaymentResponse(
        paymentId = requiredString("paymentId"),
        status = requiredString("status"),
        bookingId = requiredString("bookingId"),
        amount = BigDecimal.valueOf(getDouble("amount")),
        currency = requiredString("currency"),
        transactionId = optString("transactionId").orEmpty(),
    )

    private fun JSONObject.requiredString(key: String): String = optString(key)
        .takeIf { it.isNotBlank() && it != "null" }
        ?: throw IOException("Server response did not include $key.")

    companion object {
        const val BASE_URL = "http://10.0.2.2:18080"
    }
}
