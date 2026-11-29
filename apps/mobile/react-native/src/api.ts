import { Platform } from "react-native";
import type {
	BookingRequest,
	BookingResponse,
	FareOption,
	FlightOption,
	FlightSearchRequest,
	PaymentRequest,
	PaymentResponse,
} from "./types";

const defaultBaseUrl = Platform.OS === "android"
	? "http://10.0.2.2:18080"
	: "http://127.0.0.1:18080";

const configuredBaseUrl = __DEV__ ? process.env.EXPO_PUBLIC_TRAVEL_API_URL : undefined;
const API_BASE_URL = configuredBaseUrl
	? Platform.OS === "android"
		? configuredBaseUrl.replace("127.0.0.1", "10.0.2.2")
		: configuredBaseUrl
	: defaultBaseUrl;

type JsonRecord = Record<string, unknown>;

function isRecord(value: unknown): value is JsonRecord {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function requiredString(value: unknown, field: string): string {
	if (typeof value !== "string" || value.length === 0) {
		throw new Error(`The backend returned an invalid ${field}.`);
	}
	return value;
}

function optionalString(value: unknown): string {
	return typeof value === "string" ? value : "";
}

function requiredNumber(value: unknown, field: string): number {
	if (typeof value !== "number" && typeof value !== "string") {
		throw new Error(`The backend returned an invalid ${field}.`);
	}
	const number = typeof value === "number" ? value : Number(value);
	if (!Number.isFinite(number)) {
		throw new Error(`The backend returned an invalid ${field}.`);
	}
	return number;
}

function parseFare(value: unknown): FareOption {
	if (!isRecord(value)) {
		throw new Error("The backend returned an invalid fare.");
	}
	return {
		fareId: requiredString(value.fareId, "fare ID"),
		price: requiredNumber(value.price, "fare price"),
		currency: requiredString(value.currency, "fare currency"),
		cabinClass: optionalString(value.cabinClass),
		fareBrand: optionalString(value.fareBrand),
		description: optionalString(value.description),
	};
}

function parseFlight(value: unknown): FlightOption {
	if (!isRecord(value) || !Array.isArray(value.fareOptions)) {
		throw new Error("The backend returned an invalid flight.");
	}
	return {
		flightId: requiredString(value.flightId, "flight ID"),
		airlineName: optionalString(value.airlineName),
		flightNumber: requiredString(value.flightNumber, "flight number"),
		departureAirport: requiredString(value.departureAirport, "departure airport"),
		departureCity: optionalString(value.departureCity),
		departureTime: requiredString(value.departureTime, "departure time"),
		arrivalAirport: requiredString(value.arrivalAirport, "arrival airport"),
		arrivalCity: optionalString(value.arrivalCity),
		arrivalTime: requiredString(value.arrivalTime, "arrival time"),
		durationMinutes: requiredNumber(value.durationMinutes, "flight duration"),
		fareOptions: value.fareOptions.map(parseFare),
	};
}

function parseFlightSearch(value: unknown): FlightOption[] {
	if (!isRecord(value) || !Array.isArray(value.flights)) {
		throw new Error("The backend returned an invalid flight search response.");
	}
	return value.flights.map(parseFlight);
}

function parseBooking(value: unknown): BookingResponse {
	if (!isRecord(value) || !isRecord(value.paymentInfo)) {
		throw new Error("The backend returned an invalid booking response.");
	}
	return {
		bookingId: requiredString(value.bookingId, "booking ID"),
		status: requiredString(value.status, "booking status"),
		confirmationNumber: requiredString(value.confirmationNumber, "confirmation number"),
		paymentInfo: {
			amount: requiredNumber(value.paymentInfo.amount, "payment amount"),
			currency: requiredString(value.paymentInfo.currency, "payment currency"),
		},
	};
}

function parsePayment(value: unknown): PaymentResponse {
	if (!isRecord(value)) {
		throw new Error("The backend returned an invalid payment response.");
	}
	return {
		paymentId: optionalString(value.paymentId),
		status: requiredString(value.status, "payment status"),
		bookingId: requiredString(value.bookingId, "payment booking ID"),
		amount: requiredNumber(value.amount, "payment amount"),
		currency: requiredString(value.currency, "payment currency"),
		paymentMethod: optionalString(value.paymentMethod),
		transactionId: optionalString(value.transactionId),
	};
}

async function postJson(path: string, body: unknown): Promise<unknown> {
	let response: Response;
	try {
		response = await fetch(`${API_BASE_URL}${path}`, {
			method: "POST",
			headers: { "Content-Type": "application/json" },
			body: JSON.stringify(body),
		});
	} catch {
		throw new Error(`Could not reach the Travel OTA backend at ${API_BASE_URL}.`);
	}

	const text = await response.text();
	let payload: unknown = null;
	if (text.length > 0) {
		try {
			payload = JSON.parse(text);
		} catch {
			throw new Error(`The backend returned an invalid response (${response.status}).`);
		}
	}
	if (!response.ok) {
		const detail = isRecord(payload)
			? optionalString(payload.message) || optionalString(payload.error)
			: "";
		throw new Error(detail || text || `The backend returned HTTP ${response.status}.`);
	}
	if (payload === null) {
		throw new Error("The backend returned an empty response.");
	}
	return payload;
}

export async function searchFlights(request: FlightSearchRequest): Promise<FlightOption[]> {
	return parseFlightSearch(await postJson("/api/flights/search", request));
}

export async function bookFlight(request: BookingRequest): Promise<BookingResponse> {
	return parseBooking(await postJson("/api/flights/book", request));
}

export async function payForBooking(request: PaymentRequest): Promise<PaymentResponse> {
	return parsePayment(await postJson("/api/flights/payandissue", request));
}
