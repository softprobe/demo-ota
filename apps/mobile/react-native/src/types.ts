export type AirportCode = "LHR" | "CDG";

export type FlightSearchRequest = {
	fromCity: AirportCode;
	toCity: AirportCode;
	departureDate: string;
	tripType: "ONE_WAY";
	cabinClass: "ECONOMY";
	passengerInfo: {
		adults: 1;
		children: 0;
		infants: 0;
	};
};

export type FareOption = {
	fareId: string;
	price: number;
	currency: string;
	cabinClass: string;
	fareBrand: string;
	description: string;
};

export type FlightOption = {
	flightId: string;
	airlineName: string;
	flightNumber: string;
	departureAirport: string;
	departureCity: string;
	departureTime: string;
	arrivalAirport: string;
	arrivalCity: string;
	arrivalTime: string;
	durationMinutes: number;
	fareOptions: FareOption[];
};

export type Passenger = {
	passengerType: "ADULT";
	firstName: string;
	lastName: string;
	documentType: "PASSPORT";
	documentNumber: string;
	nationality: string;
};

export type ContactInfo = {
	phone: string;
	email: string;
	address: string;
};

export type BookingRequest = {
	flightId: string;
	fareId: string;
	passengers: [Passenger];
	contactInfo: ContactInfo;
};

export type BookingResponse = {
	bookingId: string;
	status: string;
	confirmationNumber: string;
	paymentInfo: {
		amount: number;
		currency: string;
	};
};

export type PaymentDetails = {
	cardNumber: string;
	cardHolderName: string;
	expiryDate: string;
	cvv: string;
	billingAddress: string;
	billingCity: string;
	billingCountry: string;
	billingPostalCode: string;
};

export type PaymentRequest = {
	bookingId: string;
	paymentMethod: "CREDIT_CARD";
	amount: string;
	currency: string;
	paymentDetails: PaymentDetails;
};

export type PaymentResponse = {
	paymentId: string;
	status: string;
	bookingId: string;
	amount: number;
	currency: string;
	paymentMethod: string;
	transactionId: string;
};

export type StableStage =
	| { kind: "search" }
	| { kind: "results"; flights: FlightOption[] }
	| { kind: "empty" }
	| { kind: "fares"; flights: FlightOption[]; flight: FlightOption }
	| { kind: "traveler"; flight: FlightOption; fare: FareOption }
	| { kind: "payment"; flight: FlightOption; fare: FareOption; booking: BookingResponse }
	| { kind: "confirmation"; flight: FlightOption; fare: FareOption; booking: BookingResponse; payment: PaymentResponse };

export type BookingStage =
	| StableStage
	| { kind: "searching" }
	| { kind: "booking"; flight: FlightOption; fare: FareOption }
	| { kind: "paying"; flight: FlightOption; fare: FareOption; booking: BookingResponse }
	| { kind: "error"; message: string; retryStep: "search" | "booking" | "payment"; resume: StableStage };
