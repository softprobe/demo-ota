import DateTimePicker, { type DateTimePickerEvent } from "@react-native-community/datetimepicker";
import { StatusBar } from "expo-status-bar";
import { useState, type ReactNode } from "react";
import {
	ActivityIndicator,
	KeyboardAvoidingView,
	Platform,
	Pressable,
	SafeAreaView,
	ScrollView,
	StyleSheet,
	StatusBar as NativeStatusBar,
	Text,
	TextInput,
	View,
} from "react-native";
import { bookFlight, payForBooking, searchFlights } from "./src/api";
import { dateFromIso, formatDepartureDate, formatFlightTime, initialDepartureDate, localIsoDate } from "./src/date";
import type {
	BookingRequest,
	BookingStage,
	ContactInfo,
	FareOption,
	FlightOption,
	FlightSearchRequest,
	Passenger,
	PaymentDetails,
	PaymentRequest,
	StableStage,
} from "./src/types";

type TravelerForm = {
	firstName: string;
	lastName: string;
	passportNumber: string;
	nationality: string;
	email: string;
	phone: string;
};

const SANDBOX_CARD: PaymentDetails = {
	cardNumber: "4111 1111 1111 1111",
	cardHolderName: "ALEX MORGAN",
	expiryDate: "12/28",
	cvv: "123",
	billingAddress: "1 Demo Street",
	billingCity: "San Francisco",
	billingCountry: "US",
	billingPostalCode: "94105",
};

const initialTraveler: TravelerForm = {
	firstName: "Alex",
	lastName: "Morgan",
	passportNumber: "TEST123456",
	nationality: "US",
	email: "travel-demo@example.com",
	phone: "+15550101000",
};

function messageFor(error: unknown): string {
	return error instanceof Error ? error.message : "The request could not be completed.";
}

function Button({
	label,
	onPress,
	testID,
	secondary = false,
	disabled = false,
}: {
	label: string;
	onPress: () => void;
	testID?: string;
	secondary?: boolean;
	disabled?: boolean;
}) {
	return (
		<Pressable
			accessibilityRole="button"
			accessibilityLabel={label}
		testID={testID}
		onPress={onPress}
		disabled={disabled}
		style={({ pressed }) => [
			styles.button,
			secondary && styles.secondaryButton,
			disabled && styles.disabledButton,
			pressed && !disabled && styles.pressedButton,
		]}
		>
			<Text style={[styles.buttonText, secondary && styles.secondaryButtonText]}>{label}</Text>
		</Pressable>
	);
}

function Field({
	label,
	testID,
	value,
	onChangeText,
	keyboardType,
	secureTextEntry = false,
	editable = true,
	autoCapitalize = "words",
}: {
	label: string;
	testID: string;
	value: string;
	onChangeText?: (value: string) => void;
	keyboardType?: "default" | "email-address" | "phone-pad" | "number-pad";
	secureTextEntry?: boolean;
	editable?: boolean;
	autoCapitalize?: "none" | "sentences" | "words" | "characters";
}) {
	return (
		<View style={styles.field}>
			<Text style={styles.fieldLabel}>{label}</Text>
			<TextInput
				accessibilityLabel={label}
				testID={testID}
				value={value}
				onChangeText={onChangeText}
				keyboardType={keyboardType}
				secureTextEntry={secureTextEntry}
				editable={editable}
				autoCapitalize={autoCapitalize}
				autoCorrect={false}
				selectTextOnFocus
				style={[styles.input, !editable && styles.readOnlyInput]}
			/>
		</View>
	);
}

function SectionTitle({ eyebrow, title, detail, testID }: { eyebrow: string; title: string; detail?: string; testID?: string }) {
	return (
		<View style={styles.sectionTitle}>
			<Text style={styles.eyebrow}>{eyebrow.toUpperCase()}</Text>
			<Text testID={testID} accessibilityLabel={testID === "availableFlights" ? "Available flights" : undefined} style={styles.title}>{title}</Text>
			{detail ? <Text style={styles.subtitle}>{detail}</Text> : null}
		</View>
	);
}

function Card({ children }: { children: ReactNode }) {
	return <View style={styles.card}>{children}</View>;
}

function FlightSummary({ flight, date, fare }: { flight: FlightOption; date: string; fare?: FareOption }) {
	return (
		<Card>
			<View style={styles.rowBetween}>
				<View>
					<Text style={styles.route}>{flight.departureAirport} <Text style={styles.routeArrow}>→</Text> {flight.arrivalAirport}</Text>
					<Text style={styles.muted}>{formatDepartureDate(date)} · {flight.flightNumber}</Text>
				</View>
				{fare ? <Text style={styles.price}>{fare.currency} {fare.price.toFixed(2)}</Text> : null}
			</View>
			<View style={styles.flightTimes}>
				<View>
					<Text style={styles.time}>{formatFlightTime(flight.departureTime)}</Text>
					<Text style={styles.muted}>{flight.departureAirport}</Text>
				</View>
				<Text style={styles.duration}>{Math.floor(flight.durationMinutes / 60)}h {flight.durationMinutes % 60}m</Text>
				<View style={styles.alignRight}>
					<Text style={styles.time}>{formatFlightTime(flight.arrivalTime)}</Text>
					<Text style={styles.muted}>{flight.arrivalAirport}</Text>
				</View>
			</View>
			{flight.airlineName ? <Text style={styles.airline}>{flight.airlineName}</Text> : null}
		</Card>
	);
}

function App() {
	const [stage, setStage] = useState<BookingStage>({ kind: "search" });
	const [departureDate, setDepartureDate] = useState(initialDepartureDate);
	const [showDatePicker, setShowDatePicker] = useState(false);
	const [traveler, setTraveler] = useState<TravelerForm>(initialTraveler);
	const [card, setCard] = useState<PaymentDetails>(SANDBOX_CARD);
	const [formError, setFormError] = useState("");

	function updateTraveler<K extends keyof TravelerForm>(key: K, value: TravelerForm[K]) {
		setTraveler((current) => ({ ...current, [key]: value }));
	}

	function updateCard<K extends keyof PaymentDetails>(key: K, value: PaymentDetails[K]) {
		setCard((current) => ({ ...current, [key]: value }));
	}

	async function runSearch() {
		setFormError("");
		setStage({ kind: "searching" });
		const request: FlightSearchRequest = {
			fromCity: "LHR",
			toCity: "CDG",
			departureDate,
			tripType: "ONE_WAY",
			cabinClass: "ECONOMY",
			passengerInfo: { adults: 1, children: 0, infants: 0 },
		};
		try {
			const flights = (await searchFlights(request)).filter((flight) => flight.fareOptions.length > 0);
			setStage(flights.length === 0 ? { kind: "empty" } : { kind: "results", flights });
		} catch (error) {
			setStage({ kind: "error", message: messageFor(error), retryStep: "search", resume: { kind: "search" } });
		}
	}

	function validateTraveler(): string | null {
		if (!traveler.firstName.trim() || !traveler.lastName.trim() || !traveler.passportNumber.trim() || !traveler.nationality.trim()) {
			return "Enter the fictional passenger's name, passport number, and nationality.";
		}
		if (!traveler.email.includes("@") || !traveler.phone.trim()) {
			return "Enter a valid email address and phone number.";
		}
		return null;
	}

	async function runBooking(flight: FlightOption, fare: FareOption) {
		const validationError = validateTraveler();
		if (validationError) {
			setFormError(validationError);
			setStage({ kind: "traveler", flight, fare });
			return;
		}
		setFormError("");
		setStage({ kind: "booking", flight, fare });
		const passenger: Passenger = {
			passengerType: "ADULT",
			firstName: traveler.firstName.trim(),
			lastName: traveler.lastName.trim(),
			documentType: "PASSPORT",
			documentNumber: traveler.passportNumber.trim(),
			nationality: traveler.nationality.trim().toUpperCase(),
		};
		const contactInfo: ContactInfo = {
			phone: traveler.phone.trim(),
			email: traveler.email.trim(),
			address: "1 Demo Street, San Francisco, CA 94105",
		};
		const request: BookingRequest = {
			flightId: flight.flightId,
			fareId: fare.fareId,
			passengers: [passenger],
			contactInfo,
		};
		try {
			const booking = await bookFlight(request);
			setStage({ kind: "payment", flight, fare, booking });
		} catch (error) {
			setStage({ kind: "error", message: messageFor(error), retryStep: "booking", resume: { kind: "traveler", flight, fare } });
		}
	}

	async function runPayment(flight: FlightOption, fare: FareOption, booking: Extract<BookingStage, { kind: "payment" }>['booking']) {
		const digits = card.cardNumber.replace(/\D/g, "");
		if (digits.length < 12 || !card.cardHolderName.trim() || !card.expiryDate.trim() || !card.cvv.trim()) {
			setFormError("Complete the sandbox card details to continue.");
			setStage({ kind: "payment", flight, fare, booking });
			return;
		}
		setFormError("");
		setStage({ kind: "paying", flight, fare, booking });
		const request: PaymentRequest = {
			bookingId: booking.bookingId,
			paymentMethod: "CREDIT_CARD",
			amount: booking.paymentInfo.amount.toFixed(2),
			currency: booking.paymentInfo.currency,
			paymentDetails: {
				...card,
				cardNumber: digits,
				cardHolderName: card.cardHolderName.trim(),
				cvv: card.cvv.trim(),
			},
		};
		try {
			const payment = await payForBooking(request);
			if (payment.status !== "SUCCESS") {
				throw new Error(`Payment returned ${payment.status || "no status"}.`);
			}
			setStage({ kind: "confirmation", flight, fare, booking, payment });
		} catch (error) {
			setStage({ kind: "error", message: messageFor(error), retryStep: "payment", resume: { kind: "payment", flight, fare, booking } });
		}
	}

	async function retry(stageToResume: StableStage) {
		switch (stageToResume.kind) {
			case "search":
				await runSearch();
				return;
			case "traveler":
				await runBooking(stageToResume.flight, stageToResume.fare);
				return;
			case "payment":
				await runPayment(stageToResume.flight, stageToResume.fare, stageToResume.booking);
				return;
			default:
				setStage(stageToResume);
		}
	}

	function handleDateChange(event: DateTimePickerEvent, selectedDate?: Date) {
		if (selectedDate && event.type === "set") {
			setDepartureDate(localIsoDate(selectedDate));
		}
		setShowDatePicker(false);
	}

	function renderSearch() {
		return (
			<>
				<SectionTitle eyebrow="Travel OTA" title="Find your next flight" detail="A simple London to Paris booking journey." />
				<Card>
					<View style={styles.tripBadge}><Text style={styles.tripBadgeText}>ONE WAY · 1 TRAVELER · ECONOMY</Text></View>
					<Field label="Origin" testID="origin" value="London Heathrow (LHR)" editable={false} />
					<Field label="Destination" testID="destination" value="Paris Charles de Gaulle (CDG)" editable={false} />
					<View style={styles.field}>
						<Text style={styles.fieldLabel}>Departure date</Text>
						<Pressable
							accessibilityRole="button"
							accessibilityLabel="Departure date"
							testID="departureDate"
							onPress={() => setShowDatePicker(true)}
							style={styles.dateButton}
						>
							<Text style={styles.dateButtonText}>{formatDepartureDate(departureDate)}</Text>
							<Text style={styles.dateChevron}>⌄</Text>
						</Pressable>
					</View>
					{showDatePicker ? (
						<DateTimePicker
							accessibilityLabel="Departure date"
							value={dateFromIso(departureDate)}
							mode="date"
							display={Platform.OS === "ios" ? "compact" : "default"}
							minimumDate={new Date()}
							onChange={handleDateChange}
						/>
					) : null}
					{formError ? <Text style={styles.errorText}>{formError}</Text> : null}
					<Button label="Search flights" testID="searchFlights" onPress={runSearch} />
				</Card>
				<Text style={styles.helper}>This demo uses live results from the Travel OTA backend and fictional traveler data.</Text>
			</>
		);
	}

	function renderResults(flights: FlightOption[]) {
		return (
			<>
				<SectionTitle eyebrow="Flight search" title="Available flights" detail={`${formatDepartureDate(departureDate)} · LHR to CDG`} testID="availableFlights" />
				{flights.map((flight, index) => {
					const lowestFare = flight.fareOptions.reduce((lowest, fare) => fare.price < lowest.price ? fare : lowest);
					return (
						<View key={`${flight.flightId}-${index}`}>
							<FlightSummary flight={flight} date={departureDate} fare={lowestFare} />
							<View style={styles.cardButton}><Button label="Select flight" testID="selectFlight" onPress={() => setStage({ kind: "fares", flights, flight })} /></View>
						</View>
					);
				})}
				<Button label="Change departure date" secondary onPress={() => setStage({ kind: "search" })} />
			</>
		);
	}

	function renderFares(flights: FlightOption[], flight: FlightOption) {
		return (
			<>
				<SectionTitle eyebrow="Choose a fare" title="Select the fare that fits" detail={`${flight.airlineName} ${flight.flightNumber}`} />
				<FlightSummary flight={flight} date={departureDate} />
				{flight.fareOptions.map((fare) => (
					<Card key={fare.fareId}>
						<View style={styles.rowBetween}>
							<View style={styles.fareCopy}>
								<Text style={styles.cardTitle}>{fare.fareBrand || "Standard"}</Text>
								<Text style={styles.muted}>{fare.description || fare.cabinClass || "Economy fare"}</Text>
							</View>
							<Text style={styles.price}>{fare.currency} {fare.price.toFixed(2)}</Text>
						</View>
						<View style={styles.cardButton}><Button label="Choose fare" testID="chooseFare" onPress={() => { setFormError(""); setStage({ kind: "traveler", flight, fare }); }} /></View>
					</Card>
				))}
				<Button label="Back to flights" secondary onPress={() => setStage({ kind: "results", flights })} />
			</>
		);
	}

	function renderTraveler(flight: FlightOption, fare: FareOption) {
		return (
			<>
				<SectionTitle eyebrow="Traveler details" title="Who is traveling?" detail="Use fictional details for this demo booking." />
				<FlightSummary flight={flight} date={departureDate} fare={fare} />
				<Card>
					<Field label="First name" testID="firstName" value={traveler.firstName} onChangeText={(value) => updateTraveler("firstName", value)} />
					<Field label="Last name" testID="lastName" value={traveler.lastName} onChangeText={(value) => updateTraveler("lastName", value)} />
					<Field label="Passport number" testID="passportNumber" value={traveler.passportNumber} onChangeText={(value) => updateTraveler("passportNumber", value)} autoCapitalize="characters" />
					<Field label="Nationality" testID="nationality" value={traveler.nationality} onChangeText={(value) => updateTraveler("nationality", value)} autoCapitalize="characters" />
					<Field label="Email" testID="email" value={traveler.email} onChangeText={(value) => updateTraveler("email", value)} keyboardType="email-address" autoCapitalize="none" />
					<Field label="Phone" testID="phone" value={traveler.phone} onChangeText={(value) => updateTraveler("phone", value)} keyboardType="phone-pad" autoCapitalize="none" />
					{formError ? <Text style={styles.errorText}>{formError}</Text> : null}
					<Button label="Continue to payment" testID="continueToPayment" onPress={() => runBooking(flight, fare)} />
				</Card>
				<Button label="Back to fares" secondary onPress={() => setStage({ kind: "fares", flights: [flight], flight })} />
			</>
		);
	}

	function renderPayment(flight: FlightOption, fare: FareOption, booking: Extract<BookingStage, { kind: "payment" }>['booking']) {
		return (
			<>
				<SectionTitle eyebrow="Sandbox payment" title="Complete your booking" detail="The card below is fictional test data." />
				<FlightSummary flight={flight} date={departureDate} fare={fare} />
				<Card>
					<View style={styles.rowBetween}>
						<Text style={styles.fieldLabel}>Booking reference</Text>
						<Text style={styles.bookingId}>{booking.bookingId}</Text>
					</View>
					<View style={styles.amountRow}>
						<Text style={styles.cardTitle}>Total</Text>
						<Text style={styles.total}>{booking.paymentInfo.currency} {booking.paymentInfo.amount.toFixed(2)}</Text>
					</View>
					<Field label="Card number" testID="cardNumber" value={card.cardNumber} onChangeText={(value) => updateCard("cardNumber", value)} keyboardType="number-pad" autoCapitalize="none" />
					<Field label="Name on card" testID="nameOnCard" value={card.cardHolderName} onChangeText={(value) => updateCard("cardHolderName", value)} autoCapitalize="characters" />
					<View style={styles.twoColumns}>
						<View style={styles.column}><Field label="Expiry date" testID="expiryDate" value={card.expiryDate} onChangeText={(value) => updateCard("expiryDate", value)} keyboardType="number-pad" autoCapitalize="none" /></View>
						<View style={styles.column}><Field label="Security code" testID="securityCode" value={card.cvv} onChangeText={(value) => updateCard("cvv", value)} keyboardType="number-pad" secureTextEntry autoCapitalize="none" /></View>
					</View>
					{formError ? <Text style={styles.errorText}>{formError}</Text> : null}
					<Button label="Pay" testID="pay" onPress={() => runPayment(flight, fare, booking)} />
				</Card>
				<Text style={styles.helper}>Sandbox card: 4111 1111 1111 1111 · 12/28 · 123</Text>
			</>
		);
	}

	function renderConfirmation(stageValue: Extract<BookingStage, { kind: "confirmation" }>) {
		const { flight, fare, booking, payment } = stageValue;
		return (
			<>
				<Card>
					<View style={styles.successMark}><Text style={styles.successCheck}>✓</Text></View>
					<Text testID="bookingConfirmed" accessibilityLabel="Booking confirmed" style={styles.confirmTitle}>Booking confirmed</Text>
					<Text style={styles.confirmSubtitle}>Your flight is booked and the sandbox payment succeeded.</Text>
					<View style={styles.confirmationBox}>
						<Text style={styles.eyebrow}>CONFIRMATION NUMBER</Text>
						<Text style={styles.confirmationNumber}>{booking.confirmationNumber}</Text>
					</View>
				</Card>
				<FlightSummary flight={flight} date={departureDate} fare={fare} />
				<Card>
					<Text style={styles.cardTitle}>Traveler</Text>
					<Text style={styles.bodyText}>{traveler.firstName} {traveler.lastName}</Text>
					<View style={styles.divider} />
					<View style={styles.rowBetween}>
						<Text style={styles.bodyText}>Booking {booking.bookingId}</Text>
						<Text style={styles.paid}>PAID</Text>
					</View>
					<Text style={styles.muted}>{payment.currency} {payment.amount.toFixed(2)} · {payment.paymentMethod || "CREDIT_CARD"}</Text>
				</Card>
				<Button label="Start another search" onPress={() => { setFormError(""); setStage({ kind: "search" }); setDepartureDate(initialDepartureDate()); }} />
			</>
		);
	}

	function renderStage() {
		switch (stage.kind) {
			case "search": return renderSearch();
			case "searching":
				return <LoadingCard title="Searching flights" detail="Checking live LHR to CDG availability." />;
			case "results": return renderResults(stage.flights);
			case "empty":
				return <EmptyCard date={departureDate} onChangeDate={() => setStage({ kind: "search" })} />;
			case "fares": return renderFares(stage.flights, stage.flight);
			case "traveler": return renderTraveler(stage.flight, stage.fare);
			case "booking":
				return <LoadingCard title="Creating your booking" detail="Sending traveler details to the Travel OTA backend." />;
			case "payment": return renderPayment(stage.flight, stage.fare, stage.booking);
			case "paying":
				return <LoadingCard title="Processing payment" detail="Waiting for sandbox authorization." />;
			case "confirmation": return renderConfirmation(stage);
			case "error":
				return (
					<Card>
						<Text style={styles.errorTitle}>We could not finish that step</Text>
						<Text style={styles.errorText}>{stage.message}</Text>
						<View style={styles.cardButton}><Button label="Try again" onPress={() => retry(stage.resume)} /></View>
						<Button label="Back" secondary onPress={() => setStage(stage.resume)} />
					</Card>
				);
			default: {
				const exhaustive: never = stage;
				return exhaustive;
			}
		}
	}

	return (
		<SafeAreaView style={styles.safeArea}>
			<StatusBar style="dark" />
			<KeyboardAvoidingView style={styles.flex} behavior={Platform.OS === "ios" ? "padding" : undefined}>
				<ScrollView contentContainerStyle={styles.content} keyboardShouldPersistTaps="handled">
					<View style={styles.topBar}>
						<View style={styles.brandMark}><Text style={styles.brandMarkText}>T</Text></View>
						<View style={styles.brandCopy}>
							<Text style={styles.brandName}>Travel OTA</Text>
							<Text style={styles.brandMeta}>FLIGHT BOOKING DEMO</Text>
						</View>
						<View style={styles.liveBadge}><View style={styles.liveDot} /><Text style={styles.liveText}>LIVE API</Text></View>
					</View>
					{renderStage()}
					<Text style={styles.footer}>Fictional traveler and sandbox payment data only.</Text>
				</ScrollView>
			</KeyboardAvoidingView>
		</SafeAreaView>
	);
}

function LoadingCard({ title, detail }: { title: string; detail: string }) {
	return (
		<Card>
			<ActivityIndicator color="#1B5268" size="small" />
			<Text style={styles.cardTitle}>{title}</Text>
			<Text style={styles.muted}>{detail}</Text>
		</Card>
	);
}

function EmptyCard({ date, onChangeDate }: { date: string; onChangeDate: () => void }) {
	return (
		<Card>
			<Text style={styles.emptyIcon}>✈</Text>
			<Text style={styles.cardTitle}>No flights found</Text>
			<Text style={styles.muted}>No selectable LHR to CDG flights are available for {formatDepartureDate(date)}. Choose another future date and search again.</Text>
			<View style={styles.cardButton}><Button label="Change departure date" onPress={onChangeDate} /></View>
		</Card>
	);
}

const styles = StyleSheet.create({
	safeArea: {
		flex: 1,
		backgroundColor: "#F4F7F8",
		paddingTop: Platform.OS === "android" ? NativeStatusBar.currentHeight ?? 0 : 0,
	},
	flex: { flex: 1 },
	content: { paddingHorizontal: 20, paddingTop: 12, paddingBottom: 28, gap: 16 },
	topBar: { flexDirection: "row", alignItems: "center", marginBottom: 12 },
	brandMark: { width: 42, height: 42, borderRadius: 14, alignItems: "center", justifyContent: "center", backgroundColor: "#173B57" },
	brandMarkText: { color: "#FFFFFF", fontSize: 21, fontWeight: "800" },
	brandCopy: { marginLeft: 10, flex: 1 },
	brandName: { color: "#173B57", fontSize: 16, fontWeight: "800" },
	brandMeta: { color: "#748491", fontSize: 9, fontWeight: "700", letterSpacing: 1.1, marginTop: 2 },
	liveBadge: { flexDirection: "row", alignItems: "center", borderWidth: 1, borderColor: "#DCE8E7", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 7, backgroundColor: "#FFFFFF" },
	liveDot: { width: 7, height: 7, borderRadius: 4, backgroundColor: "#4B978E", marginRight: 6 },
	liveText: { color: "#53746F", fontSize: 9, fontWeight: "800", letterSpacing: 0.8 },
	sectionTitle: { gap: 5, marginBottom: 1 },
	eyebrow: { color: "#628276", fontSize: 10, fontWeight: "800", letterSpacing: 1.4 },
	title: { color: "#173B57", fontSize: 27, lineHeight: 33, fontWeight: "800" },
	subtitle: { color: "#687B89", fontSize: 14, lineHeight: 20 },
	card: { backgroundColor: "#FFFFFF", borderRadius: 18, padding: 18, borderWidth: 1, borderColor: "#E7ECEE", shadowColor: "#173B57", shadowOpacity: 0.04, shadowRadius: 12, shadowOffset: { width: 0, height: 5 }, elevation: 2, gap: 13 },
	tripBadge: { alignSelf: "flex-start", backgroundColor: "#EEF5F3", borderRadius: 20, paddingHorizontal: 10, paddingVertical: 7, marginBottom: 2 },
	tripBadgeText: { color: "#577B73", fontSize: 9, fontWeight: "800", letterSpacing: 0.7 },
	field: { gap: 6, marginBottom: 2 },
	fieldLabel: { color: "#42596B", fontSize: 12, fontWeight: "700" },
	input: { minHeight: 48, borderWidth: 1, borderColor: "#DDE5E8", borderRadius: 12, paddingHorizontal: 13, color: "#1D3547", fontSize: 15, backgroundColor: "#FBFCFC" },
	readOnlyInput: { color: "#2F5264", backgroundColor: "#F4F7F8" },
	dateButton: { minHeight: 48, borderWidth: 1, borderColor: "#DDE5E8", borderRadius: 12, paddingHorizontal: 13, flexDirection: "row", alignItems: "center", justifyContent: "space-between", backgroundColor: "#FBFCFC" },
	dateButtonText: { color: "#1D3547", fontSize: 15, fontWeight: "600" },
	dateChevron: { color: "#547A76", fontSize: 21, marginTop: -5 },
	button: { minHeight: 50, borderRadius: 13, alignItems: "center", justifyContent: "center", backgroundColor: "#1B5268", paddingHorizontal: 18 },
	buttonText: { color: "#FFFFFF", fontSize: 15, fontWeight: "800" },
	secondaryButton: { backgroundColor: "#F0F4F5", borderWidth: 1, borderColor: "#DCE5E8" },
	secondaryButtonText: { color: "#39596B" },
	disabledButton: { opacity: 0.55 },
	pressedButton: { opacity: 0.82 },
	helper: { color: "#71818B", fontSize: 12, lineHeight: 18, textAlign: "center", paddingHorizontal: 10 },
	errorText: { color: "#A84B50", fontSize: 13, lineHeight: 19 },
	errorTitle: { color: "#8F3F47", fontSize: 20, fontWeight: "800" },
	cardButton: { marginTop: 2 },
	rowBetween: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12 },
	route: { color: "#173B57", fontSize: 18, fontWeight: "800" },
	routeArrow: { color: "#4B948A" },
	muted: { color: "#71818B", fontSize: 12, lineHeight: 18 },
	price: { color: "#1A5266", fontSize: 17, fontWeight: "800" },
	flightTimes: { flexDirection: "row", alignItems: "center", justifyContent: "space-between", borderTopWidth: 1, borderTopColor: "#EDF0F1", paddingTop: 13 },
	time: { color: "#1E394E", fontSize: 17, fontWeight: "800" },
	duration: { color: "#6D7C85", fontSize: 12 },
	alignRight: { alignItems: "flex-end" },
	airline: { color: "#537183", fontSize: 12, fontWeight: "600" },
	cardTitle: { color: "#1C3D53", fontSize: 16, fontWeight: "800" },
	fareCopy: { flex: 1, gap: 4 },
	bookingId: { color: "#21465D", fontSize: 12, fontWeight: "700" },
	amountRow: { flexDirection: "row", justifyContent: "space-between", alignItems: "center", borderTopWidth: 1, borderTopColor: "#EAEFF0", paddingTop: 12 },
	total: { color: "#173B57", fontSize: 19, fontWeight: "800" },
	twoColumns: { flexDirection: "row", gap: 12 },
	column: { flex: 1 },
	successMark: { width: 58, height: 58, borderRadius: 30, backgroundColor: "#E8F4F0", alignItems: "center", justifyContent: "center", alignSelf: "center" },
	successCheck: { color: "#347C6F", fontSize: 32, fontWeight: "800" },
	confirmTitle: { color: "#173B57", fontSize: 25, fontWeight: "800", textAlign: "center" },
	confirmSubtitle: { color: "#6B7E88", fontSize: 13, lineHeight: 19, textAlign: "center" },
	confirmationBox: { alignItems: "center", backgroundColor: "#F0F6F4", borderRadius: 14, padding: 14, gap: 4 },
	confirmationNumber: { color: "#1E596A", fontSize: 24, fontWeight: "900", letterSpacing: 1.2 },
	bodyText: { color: "#203C4F", fontSize: 14, fontWeight: "600" },
	divider: { borderTopWidth: 1, borderTopColor: "#E8ECEE", marginVertical: 2 },
	paid: { color: "#39806E", fontSize: 11, fontWeight: "900", letterSpacing: 0.9 },
	emptyIcon: { color: "#4D8B83", fontSize: 28 },
	footer: { color: "#81909A", fontSize: 10, textAlign: "center", marginTop: 4 },
});

export default App;
