package org.example.controller

import jakarta.validation.Valid
import org.example.model.BaggageRequest
import org.example.model.BookingRequest
import org.example.model.ChangeFlightRequest
import org.example.model.FlightSearchRequest
import org.example.model.OrderQueryRequest
import org.example.model.PaymentRequest
import org.example.model.PaymentResponse
import org.example.model.RefundRequest
import org.example.service.AuthenticateService
import org.example.service.FlightService
import org.slf4j.LoggerFactory
import org.springframework.http.ResponseEntity
import org.springframework.web.bind.annotation.CrossOrigin
import org.springframework.web.bind.annotation.PostMapping
import org.springframework.web.bind.annotation.RequestBody
import org.springframework.web.bind.annotation.RequestMapping
import org.springframework.web.bind.annotation.RestController
import java.time.LocalDateTime

@RestController
@RequestMapping("/api/flights")
@CrossOrigin(origins = ["*"])
class KotlinFlightController(
    private val flightService: FlightService,
    private val authenticateService: AuthenticateService,
) {
    private val logger = LoggerFactory.getLogger(KotlinFlightController::class.java)

    @PostMapping("/search")
    fun searchFlights(@Valid @RequestBody request: FlightSearchRequest): ResponseEntity<Any> =
        respond("Flight search failed") {
            val authenticated = authenticateService.authenticate("user_e2e", "pass_secret")
            logger.info("Internal Authentication Service result: {}", authenticated)
            flightService.searchFlights(request)
        }

    @PostMapping("/book")
    fun bookFlight(@Valid @RequestBody request: BookingRequest): ResponseEntity<Any> =
        respond("Flight booking failed") { flightService.bookFlight(request) }

    @PostMapping("/payandissue")
    fun payAndIssue(@Valid @RequestBody request: PaymentRequest): ResponseEntity<PaymentResponse> =
        try {
            ResponseEntity.ok(flightService.payAndIssue(request))
        } catch (_: Exception) {
            ResponseEntity.badRequest().build()
        }

    @PostMapping("/orders/query")
    fun queryOrder(@Valid @RequestBody request: OrderQueryRequest): ResponseEntity<Any> =
        respond("Order query failed") { flightService.queryOrder(request) }

    @PostMapping("/refund/process")
    fun processRefund(@Valid @RequestBody request: RefundRequest): ResponseEntity<Any> =
        respond("Refund processing failed") { flightService.processRefund(request) }

    @PostMapping("/change")
    fun changeFlight(@Valid @RequestBody request: ChangeFlightRequest): ResponseEntity<Any> =
        respond("Flight change failed") { flightService.changeFlight(request) }

    @PostMapping("/baggage/purchase")
    fun purchaseBaggage(@Valid @RequestBody request: BaggageRequest): ResponseEntity<Any> =
        respond("Baggage purchase failed") { flightService.purchaseBaggage(request) }

    private fun respond(error: String, operation: () -> Any): ResponseEntity<Any> =
        try {
            ResponseEntity.ok(operation())
        } catch (exception: Exception) {
            ResponseEntity.badRequest().body(
                mapOf(
                    "error" to error,
                    "message" to exception.message,
                    "timestamp" to LocalDateTime.now(),
                ),
            )
        }
}
