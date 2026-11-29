#!/usr/bin/env node

const DEFAULT_BASE_URL = "http://127.0.0.1:18080";
const SANDBOX_CARD = {
	cardNumber: "4111111111111111",
	cardHolderName: "ALEX MORGAN",
	expiryDate: "12/28",
	cvv: "123",
	billingAddress: "1 Demo Street",
	billingCity: "San Francisco",
	billingCountry: "US",
	billingPostalCode: "94105",
};

function parseBaseUrl(args) {
	let baseUrl = DEFAULT_BASE_URL;
	for (let index = 0; index < args.length; index += 1) {
		if (args[index] === "--help" || args[index] === "-h") {
			console.log("Usage: node scripts/mobile-backend-smoke.mjs [--base-url http://127.0.0.1:18080]");
			process.exit(0);
		}
		if (args[index] !== "--base-url" || !args[index + 1]) {
			throw new Error("Use --base-url followed by the Docker host URL.");
		}
		baseUrl = args[index + 1];
		index += 1;
	}

	const url = new URL(baseUrl);
	if (url.protocol !== "http:" && url.protocol !== "https:") {
		throw new Error("The backend URL must use HTTP or HTTPS.");
	}
	return url.toString().replace(/\/$/, "");
}

async function postJson(baseUrl, path, body, { waitForServer = false } = {}) {
	const readyDeadline = Date.now() + 90_000;
	let response;
	while (!response) {
		try {
			response = await fetch(`${baseUrl}${path}`, {
				method: "POST",
				headers: { "Content-Type": "application/json" },
				body: JSON.stringify(body),
				signal: AbortSignal.timeout(90_000),
			});
		} catch (error) {
			if (!waitForServer || Date.now() >= readyDeadline) {
				throw new Error(`${path} could not reach ${baseUrl}: ${error.message}`);
			}
			await new Promise((resolve) => setTimeout(resolve, 1_000));
		}
	}

	const text = await response.text();
	let data;
	try {
		data = text ? JSON.parse(text) : null;
	} catch {
		throw new Error(`${path} returned non-JSON data with HTTP ${response.status}.`);
	}
	if (!response.ok) {
		const detail = data?.message ?? data?.error ?? (text || "empty response body");
		throw new Error(`${path} returned HTTP ${response.status}: ${detail}`);
	}
	if (!data || typeof data !== "object") {
		throw new Error(`${path} returned an empty or malformed JSON response.`);
	}
	return data;
}

function futureDepartureDate() {
	const date = new Date();
	date.setUTCDate(date.getUTCDate() + 14);
	return date.toISOString().slice(0, 10);
}

function selectFlightAndFare(searchResponse) {
	if (!Array.isArray(searchResponse.flights) || searchResponse.flights.length === 0) {
		throw new Error("Search returned no flights. Check the date and upstream NDC availability.");
	}

	const flight = searchResponse.flights.find((candidate) =>
		candidate.departureAirport === "LHR"
		&& candidate.arrivalAirport === "CDG"
		&& typeof candidate.flightId === "string"
		&& candidate.flightId.length > 0
		&& Array.isArray(candidate.fareOptions)
		&& candidate.fareOptions.some((fare) =>
			typeof fare.fareId === "string"
			&& fare.fareId.length > 0
			&& Number.isFinite(Number(fare.price))
			&& Number(fare.price) > 0
			&& typeof fare.currency === "string"
			&& fare.currency.length > 0,
		),
	);
	if (!flight) {
		throw new Error("Search returned no selectable LHR-to-CDG fare.");
	}

	const fare = flight.fareOptions.find((candidate) =>
		typeof candidate.fareId === "string"
		&& candidate.fareId.length > 0
		&& Number.isFinite(Number(candidate.price))
		&& Number(candidate.price) > 0
		&& typeof candidate.currency === "string"
		&& candidate.currency.length > 0,
	);
	if (!fare) {
		throw new Error(`Flight ${flight.flightId} has no valid fare.`);
	}
	return { flight, fare };
}

async function main() {
	const baseUrl = parseBaseUrl(process.argv.slice(2));
	const departureDate = futureDepartureDate();
	const search = await postJson(baseUrl, "/api/flights/search", {
		fromCity: "LHR",
		toCity: "CDG",
		departureDate,
		tripType: "ONE_WAY",
		cabinClass: "ECONOMY",
		passengerInfo: { adults: 1, children: 0, infants: 0 },
	}, { waitForServer: true });
	const { flight, fare } = selectFlightAndFare(search);

	const booking = await postJson(baseUrl, "/api/flights/book", {
		flightId: flight.flightId,
		fareId: fare.fareId,
		passengers: [{
			passengerType: "ADULT",
			firstName: "Alex",
			lastName: "Morgan",
			documentType: "PASSPORT",
			documentNumber: "TEST123456",
			nationality: "US",
		}],
		contactInfo: {
			phone: "+15550101000",
			email: "travel-demo@example.com",
			address: "1 Demo Street, San Francisco, CA 94105",
		},
	});
	if (typeof booking.bookingId !== "string" || booking.bookingId.length === 0) {
		throw new Error("Booking response has no booking ID.");
	}
	if (typeof booking.confirmationNumber !== "string" || booking.confirmationNumber.length === 0) {
		throw new Error(`Booking ${booking.bookingId} has no confirmation number.`);
	}

	const amount = Number(booking.paymentInfo?.amount);
	const currency = booking.paymentInfo?.currency;
	if (!Number.isFinite(amount) || amount <= 0 || typeof currency !== "string" || currency.length === 0) {
		throw new Error(`Booking ${booking.bookingId} has no valid payment amount or currency.`);
	}

	const payment = await postJson(baseUrl, "/api/flights/payandissue", {
		bookingId: booking.bookingId,
		paymentMethod: "CREDIT_CARD",
		amount: amount.toFixed(2),
		currency,
		paymentDetails: SANDBOX_CARD,
	});
	if (payment.status !== "SUCCESS") {
		throw new Error(`Payment for ${booking.bookingId} returned ${payment.status ?? "no status"}.`);
	}

	console.log(JSON.stringify({
		result: "PASS",
		baseUrl,
		departureDate,
		route: `${flight.departureAirport}-${flight.arrivalAirport}`,
		flightsReturned: search.flights.length,
		flightNumber: flight.flightNumber,
		fareId: fare.fareId,
		amount: payment.amount,
		currency: payment.currency,
		bookingId: booking.bookingId,
		confirmationNumber: booking.confirmationNumber,
		paymentStatus: payment.status,
	}, null, 2));
}

try {
	await main();
} catch (error) {
	console.error(`Mobile backend smoke failed: ${error.message}`);
	process.exitCode = 1;
}
