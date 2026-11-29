package dev.demoota.android

import android.app.DatePickerDialog
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CardDefaults
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.rememberCoroutineScope
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.platform.LocalContext
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.ExperimentalComposeUiApi
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.semantics.testTagsAsResourceId
import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.text.input.PasswordVisualTransformation
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import kotlinx.coroutines.launch
import java.math.BigDecimal
import java.math.RoundingMode
import java.time.LocalDate
import java.time.LocalDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val debugBuild = applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE != 0
        val apiUrl = if (debugBuild) intent.getStringExtra("api_base_url") else null
        setContent { TravelOtaApp(apiUrl ?: TravelApi.BASE_URL) }
    }
}

private sealed interface BookingScreen {
    data object Search : BookingScreen
    data class Results(val flights: List<FlightOption>) : BookingScreen
    data object EmptyResults : BookingScreen
    data class Fares(val flight: FlightOption) : BookingScreen
    data class Traveler(val flight: FlightOption, val fare: FareOption) : BookingScreen
    data class Payment(val booking: BookingResponse) : BookingScreen
    data class Confirmation(val booking: BookingResponse, val payment: PaymentResponse) : BookingScreen
}

@Composable
@OptIn(ExperimentalComposeUiApi::class)
private fun TravelOtaApp(apiUrl: String) {
    val api = remember(apiUrl) { TravelApi(apiUrl) }
    val scope = rememberCoroutineScope()
    var screen by remember { mutableStateOf<BookingScreen>(BookingScreen.Search) }
    var isBusy by remember { mutableStateOf(false) }
    var errorMessage by remember { mutableStateOf<String?>(null) }
    var departureDate by rememberSaveable { mutableStateOf(LocalDate.now().plusDays(14).toString()) }
    var firstName by rememberSaveable { mutableStateOf("") }
    var lastName by rememberSaveable { mutableStateOf("") }
    var passportNumber by rememberSaveable { mutableStateOf("") }
    var nationality by rememberSaveable { mutableStateOf("US") }
    var email by rememberSaveable { mutableStateOf("") }
    var phone by rememberSaveable { mutableStateOf("") }
    var cardNumber by rememberSaveable { mutableStateOf("4111111111111111") }
    var cardHolder by rememberSaveable { mutableStateOf("") }
    var expiryDate by rememberSaveable { mutableStateOf("12/28") }
    var securityCode by rememberSaveable { mutableStateOf("123") }

    fun searchFlights() {
        val parsedDate = runCatching { LocalDate.parse(departureDate) }.getOrNull()
        if (parsedDate == null || !parsedDate.isAfter(LocalDate.now())) {
            errorMessage = "Choose a future departure date."
            screen = BookingScreen.Search
            return
        }
        errorMessage = null
        isBusy = true
        scope.launch {
            try {
                val flights = api.searchFlights(
                    FlightSearchRequest(
                        fromCity = "LHR",
                        toCity = "CDG",
                        departureDate = parsedDate.toString(),
                        tripType = "ONE_WAY",
                        cabinClass = "ECONOMY",
                        passengerInfo = PassengerCount(),
                    ),
                ).filter { flight ->
                    flight.departureAirport == "LHR" && flight.arrivalAirport == "CDG" && flight.fareOptions.isNotEmpty()
                }
                screen = if (flights.isEmpty()) BookingScreen.EmptyResults else BookingScreen.Results(flights)
            } catch (error: Exception) {
                errorMessage = error.message ?: "Flight search failed. Check the backend and try again."
            } finally {
                isBusy = false
            }
        }
    }

    fun bookFlight(flight: FlightOption, fare: FareOption) {
        if (listOf(firstName, lastName, passportNumber, nationality, email, phone).any { it.isBlank() }) {
            errorMessage = "Complete the traveler and contact fields before continuing."
            return
        }
        errorMessage = null
        isBusy = true
        scope.launch {
            try {
                val booking = api.bookFlight(
                    BookingRequest(
                        flightId = flight.flightId,
                        fareId = fare.fareId,
                        passengers = listOf(
                            Passenger(
                                passengerType = "ADULT",
                                firstName = firstName.trim(),
                                lastName = lastName.trim(),
                                documentType = "PASSPORT",
                                documentNumber = passportNumber.trim(),
                                nationality = nationality.trim().uppercase(),
                            ),
                        ),
                        contactInfo = ContactInfo(
                            phone = phone.trim(),
                            email = email.trim(),
                            address = "1 Demo Street, San Francisco, CA 94105",
                        ),
                    ),
                )
                screen = BookingScreen.Payment(booking)
            } catch (error: Exception) {
                errorMessage = error.message ?: "Booking failed. Check the details and try again."
            } finally {
                isBusy = false
            }
        }
    }

    fun pay(booking: BookingResponse) {
        if (cardHolder.isBlank() || cardNumber.filter(Char::isDigit).length != 16 || securityCode.filter(Char::isDigit).length != 3) {
            errorMessage = "Enter the demo card holder name and valid card details."
            return
        }
        errorMessage = null
        isBusy = true
        scope.launch {
            try {
                val payment = api.payAndIssue(
                    PaymentRequest(
                        bookingId = booking.bookingId,
                        paymentMethod = "CREDIT_CARD",
                        amount = booking.paymentInfo.amount,
                        currency = booking.paymentInfo.currency,
                        paymentDetails = PaymentDetails(
                            cardNumber = cardNumber.filter(Char::isDigit),
                            cardHolderName = cardHolder.trim(),
                            expiryDate = expiryDate.trim(),
                            cvv = securityCode.filter(Char::isDigit),
                        ),
                    ),
                )
                if (payment.status != "SUCCESS") {
                    throw IllegalStateException("Payment returned ${payment.status}. Check the sandbox details and try again.")
                }
                screen = BookingScreen.Confirmation(booking, payment)
            } catch (error: Exception) {
                errorMessage = error.message ?: "Payment failed. Check the sandbox details and try again."
            } finally {
                isBusy = false
            }
        }
    }

    fun retry() {
        errorMessage = null
        when (val current = screen) {
            BookingScreen.Search, BookingScreen.EmptyResults -> searchFlights()
            is BookingScreen.Results -> searchFlights()
            is BookingScreen.Fares -> searchFlights()
            is BookingScreen.Traveler -> bookFlight(current.flight, current.fare)
            is BookingScreen.Payment -> pay(current.booking)
            is BookingScreen.Confirmation -> Unit
        }
    }

    MaterialTheme(
        colorScheme = MaterialTheme.colorScheme.copy(
            primary = androidx.compose.ui.graphics.Color(0xFF164B68),
            secondary = androidx.compose.ui.graphics.Color(0xFFCC713A),
            background = androidx.compose.ui.graphics.Color(0xFFF3F6F8),
            surface = androidx.compose.ui.graphics.Color.White,
        ),
    ) {
        Scaffold { padding ->
            Surface(
                modifier = Modifier.fillMaxSize().padding(padding).semantics { testTagsAsResourceId = true },
                color = MaterialTheme.colorScheme.background,
            ) {
                Column(
                    modifier = Modifier.fillMaxSize().verticalScroll(rememberScrollState()).padding(20.dp),
                    verticalArrangement = Arrangement.spacedBy(16.dp),
                ) {
                    Header()
                    if (errorMessage != null) {
                        Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.errorContainer)) {
                            Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                                Text(errorMessage.orEmpty(), color = MaterialTheme.colorScheme.onErrorContainer)
                                Button(onClick = ::retry, enabled = !isBusy, modifier = Modifier.testTag("retry")) {
                                    Text("Retry")
                                }
                            }
                        }
                    }
                    if (isBusy) {
                        Row(horizontalArrangement = Arrangement.spacedBy(12.dp)) {
                            CircularProgressIndicator()
                            Text("Connecting to Travel OTA…", modifier = Modifier.padding(top = 8.dp))
                        }
                    }
                    when (val current = screen) {
                        BookingScreen.Search -> SearchContent(
                            departureDate = departureDate,
                            onDateChange = { departureDate = it },
                            isBusy = isBusy,
                            onSearch = ::searchFlights,
                        )
                        is BookingScreen.Results -> ResultsContent(
                            flights = current.flights,
                            onSelect = { screen = BookingScreen.Fares(it); errorMessage = null },
                            onBack = { screen = BookingScreen.Search },
                        )
                        BookingScreen.EmptyResults -> EmptyContent(
                            onChangeDate = { screen = BookingScreen.Search; errorMessage = null },
                        )
                        is BookingScreen.Fares -> FareContent(
                            flight = current.flight,
                            onChoose = { screen = BookingScreen.Traveler(current.flight, it); errorMessage = null },
                            onBack = { screen = BookingScreen.Results(listOf(current.flight)) },
                        )
                        is BookingScreen.Traveler -> TravelerContent(
                            firstName = firstName,
                            onFirstName = { firstName = it },
                            lastName = lastName,
                            onLastName = { lastName = it },
                            passportNumber = passportNumber,
                            onPassportNumber = { passportNumber = it },
                            nationality = nationality,
                            onNationality = { nationality = it },
                            email = email,
                            onEmail = { email = it },
                            phone = phone,
                            onPhone = { phone = it },
                            flight = current.flight,
                            fare = current.fare,
                            isBusy = isBusy,
                            onContinue = { bookFlight(current.flight, current.fare) },
                            onBack = { screen = BookingScreen.Fares(current.flight); errorMessage = null },
                        )
                        is BookingScreen.Payment -> PaymentContent(
                            booking = current.booking,
                            cardNumber = cardNumber,
                            onCardNumber = { cardNumber = it },
                            cardHolder = cardHolder,
                            onCardHolder = { cardHolder = it },
                            expiryDate = expiryDate,
                            onExpiryDate = { expiryDate = it },
                            securityCode = securityCode,
                            onSecurityCode = { securityCode = it },
                            isBusy = isBusy,
                            onPay = { pay(current.booking) },
                        )
                        is BookingScreen.Confirmation -> ConfirmationContent(current.booking, current.payment)
                    }
                }
            }
        }
    }
}

@Composable
private fun Header() {
    Column(verticalArrangement = Arrangement.spacedBy(4.dp)) {
        Text("TRAVEL OTA", color = MaterialTheme.colorScheme.secondary, fontWeight = FontWeight.Bold, fontSize = 12.sp)
        Text("Book a flight", style = MaterialTheme.typography.headlineMedium, fontWeight = FontWeight.Bold)
        Text("London Heathrow to Paris Charles de Gaulle", color = MaterialTheme.colorScheme.onSurfaceVariant)
    }
}

@Composable
private fun SearchContent(
    departureDate: String,
    onDateChange: (String) -> Unit,
    isBusy: Boolean,
    onSearch: () -> Unit,
) {
    val context = LocalContext.current
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SectionTitle("Search flights")
        OutlinedTextField(value = "London Heathrow (LHR)", onValueChange = {}, readOnly = true, label = { Text("Origin") }, modifier = Modifier.fillMaxWidth().testTag("origin"))
        OutlinedTextField(value = "Paris Charles de Gaulle (CDG)", onValueChange = {}, readOnly = true, label = { Text("Destination") }, modifier = Modifier.fillMaxWidth().testTag("destination"))
        Button(
            onClick = {
                val date = runCatching { LocalDate.parse(departureDate) }.getOrDefault(LocalDate.now().plusDays(14))
                DatePickerDialog(
                    context,
                    { _, year, month, day -> onDateChange(LocalDate.of(year, month + 1, day).toString()) },
                    date.year,
                    date.monthValue - 1,
                    date.dayOfMonth,
                ).apply {
                    datePicker.minDate = LocalDate.now().plusDays(1).atStartOfDay(ZoneId.systemDefault()).toInstant().toEpochMilli()
                }.show()
            },
            modifier = Modifier.fillMaxWidth().testTag("departureDate"),
        ) {
            Text("Departure date · $departureDate")
        }
        Text("1 adult · Economy", color = MaterialTheme.colorScheme.onSurfaceVariant)
        Button(onClick = onSearch, enabled = !isBusy, modifier = Modifier.fillMaxWidth().height(54.dp).testTag("searchFlights")) {
            Text("Search flights")
        }
    }
}

@Composable
private fun ResultsContent(
    flights: List<FlightOption>,
    onSelect: (FlightOption) -> Unit,
    onBack: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SectionTitle("Available flights", Modifier.testTag("availableFlights"))
        flights.forEach { flight ->
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text("${flight.airlineName} ${flight.flightNumber}", fontWeight = FontWeight.Bold)
                    Text("${flight.departureAirport} ${formatTime(flight.departureTime)}  →  ${flight.arrivalAirport} ${formatTime(flight.arrivalTime)}")
                    Text("${flight.durationMinutes / 60}h ${flight.durationMinutes % 60}m · ${flight.fareOptions.size} fares", color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Button(onClick = { onSelect(flight) }, enabled = flight.fareOptions.isNotEmpty(), modifier = Modifier.fillMaxWidth().testTag("selectFlight")) {
                        Text("Select flight")
                    }
                }
            }
        }
        Button(onClick = onBack, modifier = Modifier.fillMaxWidth().testTag("back-to-search")) { Text("Change search") }
    }
}

@Composable
private fun EmptyContent(onChangeDate: () -> Unit) {
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Column(Modifier.fillMaxWidth().padding(20.dp), verticalArrangement = Arrangement.spacedBy(10.dp)) {
            SectionTitle("No flights found")
            Text("Try another future departure date. Your traveler details are still saved.")
            Button(onClick = onChangeDate, modifier = Modifier.fillMaxWidth().testTag("change-date")) { Text("Choose another date") }
        }
    }
}

@Composable
private fun FareContent(flight: FlightOption, onChoose: (FareOption) -> Unit, onBack: () -> Unit) {
    Column(verticalArrangement = Arrangement.spacedBy(12.dp)) {
        SectionTitle("Choose fare")
        Text("${flight.airlineName} ${flight.flightNumber} · ${flight.departureAirport} to ${flight.arrivalAirport}")
        flight.fareOptions.forEach { fare ->
            Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
                Column(Modifier.fillMaxWidth().padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(fare.fareBrand.ifBlank { fare.cabinClass }, fontWeight = FontWeight.Bold)
                    if (fare.description.isNotBlank()) Text(fare.description, color = MaterialTheme.colorScheme.onSurfaceVariant)
                    Text("${fare.currency} ${fare.price.setScale(2, RoundingMode.HALF_UP)}", style = MaterialTheme.typography.titleLarge)
                    Button(onClick = { onChoose(fare) }, modifier = Modifier.fillMaxWidth().testTag("chooseFare")) { Text("Choose fare") }
                }
            }
        }
        Button(onClick = onBack, modifier = Modifier.fillMaxWidth().testTag("back-to-results")) { Text("Back to flights") }
    }
}

@Composable
private fun TravelerContent(
    firstName: String,
    onFirstName: (String) -> Unit,
    lastName: String,
    onLastName: (String) -> Unit,
    passportNumber: String,
    onPassportNumber: (String) -> Unit,
    nationality: String,
    onNationality: (String) -> Unit,
    email: String,
    onEmail: (String) -> Unit,
    phone: String,
    onPhone: (String) -> Unit,
    flight: FlightOption,
    fare: FareOption,
    isBusy: Boolean,
    onContinue: () -> Unit,
    onBack: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        SectionTitle("Traveler details")
        Text("${flight.flightNumber} · ${fare.currency} ${fare.price.setScale(2, RoundingMode.HALF_UP)}")
        Text("Use fictional demo details.", color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextFieldLabel("First name", firstName, onFirstName, "firstName")
        TextFieldLabel("Last name", lastName, onLastName, "lastName")
        TextFieldLabel("Passport number", passportNumber, onPassportNumber, "passportNumber")
        TextFieldLabel("Nationality", nationality, onNationality, "nationality")
        TextFieldLabel("Email", email, onEmail, "email", KeyboardType.Email)
        TextFieldLabel("Phone", phone, onPhone, "phone", KeyboardType.Phone)
        Button(onClick = onContinue, enabled = !isBusy, modifier = Modifier.fillMaxWidth().height(54.dp).testTag("continueToPayment")) {
            Text("Continue to payment")
        }
        Button(onClick = onBack, enabled = !isBusy, modifier = Modifier.fillMaxWidth().testTag("back-to-fares")) { Text("Back to fares") }
    }
}

@Composable
private fun PaymentContent(
    booking: BookingResponse,
    cardNumber: String,
    onCardNumber: (String) -> Unit,
    cardHolder: String,
    onCardHolder: (String) -> Unit,
    expiryDate: String,
    onExpiryDate: (String) -> Unit,
    securityCode: String,
    onSecurityCode: (String) -> Unit,
    isBusy: Boolean,
    onPay: () -> Unit,
) {
    Column(verticalArrangement = Arrangement.spacedBy(10.dp)) {
        SectionTitle("Demo payment")
        Text("Booking ${booking.bookingId}")
        Text("${booking.paymentInfo.currency} ${booking.paymentInfo.amount.setScale(2, RoundingMode.HALF_UP)}", style = MaterialTheme.typography.titleLarge)
        Text("Sandbox test card: Visa ending 1111", color = MaterialTheme.colorScheme.onSurfaceVariant)
        TextFieldLabel("Card number", cardNumber, onCardNumber, "cardNumber", KeyboardType.Number)
        TextFieldLabel("Name on card", cardHolder, onCardHolder, "nameOnCard")
        TextFieldLabel("Expiry date", expiryDate, onExpiryDate, "expiryDate")
        TextFieldLabel("Security code", securityCode, onSecurityCode, "securityCode", KeyboardType.Number, hide = true)
        Button(onClick = onPay, enabled = !isBusy, modifier = Modifier.fillMaxWidth().height(54.dp).testTag("pay")) { Text("Pay") }
    }
}

@Composable
private fun ConfirmationContent(booking: BookingResponse, payment: PaymentResponse) {
    Card(colors = CardDefaults.cardColors(containerColor = MaterialTheme.colorScheme.surface)) {
        Column(Modifier.fillMaxWidth().padding(22.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
            Text("Booking confirmed", style = MaterialTheme.typography.headlineSmall, fontWeight = FontWeight.Bold, modifier = Modifier.testTag("bookingConfirmed"))
            Text("Your payment was successful. Keep this confirmation number for your trip.")
            HorizontalDivider()
            DetailLine("Confirmation number", booking.confirmationNumber, "confirmation-number")
            DetailLine("Booking ID", booking.bookingId, "booking-id")
            DetailLine("Payment status", payment.status, "payment-status")
            DetailLine("Amount", "${payment.currency} ${payment.amount.setScale(2, RoundingMode.HALF_UP)}", "payment-amount")
        }
    }
}

@Composable
private fun TextFieldLabel(
    label: String,
    value: String,
    onValueChange: (String) -> Unit,
    id: String,
    keyboardType: KeyboardType = KeyboardType.Text,
    hide: Boolean = false,
) {
    OutlinedTextField(
        value = value,
        onValueChange = onValueChange,
        label = { Text(label) },
        singleLine = true,
        keyboardOptions = KeyboardOptions(keyboardType = keyboardType),
        visualTransformation = if (hide) PasswordVisualTransformation() else androidx.compose.ui.text.input.VisualTransformation.None,
        modifier = Modifier.fillMaxWidth().testTag(id),
    )
}

@Composable
private fun DetailLine(label: String, value: String, id: String) {
    Row(Modifier.fillMaxWidth().testTag(id), horizontalArrangement = Arrangement.SpaceBetween) {
        Text(label, color = MaterialTheme.colorScheme.onSurfaceVariant)
        Text(value, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun SectionTitle(text: String, modifier: Modifier = Modifier) {
    Text(text, style = MaterialTheme.typography.titleLarge, fontWeight = FontWeight.Bold, modifier = modifier)
}

private fun formatTime(value: String): String = runCatching {
    LocalDateTime.parse(value).format(DateTimeFormatter.ofPattern("HH:mm"))
}.getOrDefault(value)
