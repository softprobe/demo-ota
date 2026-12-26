import type { Json } from "@softprobe/injection/playwright";
import type { World } from "./world";

function fare(id: string, brand: string, value: string): Json {
  return {
    OfferItemID: id,
    Price: { TotalAmount: { Value: value, CurCode: "USD" } },
    FareDetail: { CabinClass: "ECONOMY", FareBrand: brand },
  };
}

function offer(world: World, flight: string, fares: Json[]): Json {
  return {
    Offer: {
      OfferID: `offer-${flight}`,
      OwnerCode: "DA",
      JourneyOverview: {
        FlightNumber: flight,
        Departure: { IATA_LocationCode: "LHR", CityName: "London", DateTime: `${world.date}T08:00:00` },
        Arrival: { IATA_LocationCode: "CDG", CityName: "Paris", DateTime: `${world.date}T10:15:00` },
      },
      OfferItem: fares,
    },
  };
}

export const pricedOffer = { IATA_OfferPriceRS: { Response: { PricedOffer: { OfferID: "offer-DA100" } } } };

export function authorization(world: World): Json {
  return {
    authorizationId: `auth-${world.bookingId}`, status: "AUTHORIZED", bookingId: world.bookingId, amount: 108, currency: "USD",
  };
}

export function shopping(world: World, options: { secondFlight?: boolean; flexFare?: boolean; calendar?: boolean } = {}): Json {
  const fares = [fare("fare-standard", "Standard", "100")];
  if (options.flexFare) fares.push(fare("fare-flex", "Flex", "150"));
  const offers = [offer(world, "DA100", fares)];
  if (options.secondFlight) offers.push(offer(world, "DA200", [fare("fare-second", "Standard", "120")]));
  const response: Record<string, Json> = { OffersGroup: { CarrierOffers: offers } };
  if (options.calendar) {
    response.DataLists = { Summary: { totalResults: 1, datePrices: [{ date: world.date, minPrice: "100", selected: true }] } };
  }
  return { IATA_AirShoppingRS: { Response: response } };
}

export function orderView(world: World, status: string, paymentStatus: string) {
  return {
    IATA_OrderViewRS: {
      Response: {
        Order: {
          OrderID: world.bookingId,
          BookingRefID: world.confirmation,
          StatusCode: status,
          FlightInfo: {
            flightId: "offer-DA100",
            flightNumber: "DA100",
            departureAirport: "LHR",
            departureCity: "London",
            departureTime: `${world.date}T08:00:00`,
            arrivalAirport: "CDG",
            arrivalCity: "Paris",
            arrivalTime: `${world.date}T10:15:00`,
            cabinClass: "ECONOMY",
          },
          Passengers: [{
            passengerId: "pax-1",
            passengerType: "ADULT",
            firstName: "Alex",
            lastName: "Chen",
            documentType: "PASSPORT",
            documentNumber: "TEST123",
          }],
          PaymentInfo: { amount: "108", currency: "USD", paymentMethod: world.paymentMethod, paymentStatus },
        },
      },
    },
  };
}

export function payment(world: World, status: string, amount: string): Json {
  return {
    IATA_OrderViewRS: {
      Response: {
        Payment: {
          paymentId: `pay-${world.bookingId}`,
          bookingId: world.bookingId,
          amount,
          currency: "USD",
          status,
          paymentMethod: world.paymentMethod,
          transactionId: `tx-${world.bookingId}`,
          message: status === "SUCCESS" ? "Ticket issued" : "Payment failed",
        },
      },
    },
  };
}

export function refund(world: World, status: string, amount: string, reason = "Fare is non-refundable"): Json {
  return {
    IATA_OrderViewRS: {
      Response: {
        Refund: {
          refundId: `rf-${world.bookingId}`,
          bookingId: world.bookingId,
          confirmationNumber: world.confirmation,
          status,
          refundAmount: "108",
          cancellationFee: "8",
          netRefundAmount: amount,
          currency: "USD",
          message: status === "SUCCESS" ? "Refund accepted" : "Refund refused",
          failureReason: status === "SUCCESS" ? null : reason,
        },
      },
    },
  };
}

export function change(world: World, status: string, difference: string): Json {
  return {
    IATA_OrderViewRS: {
      Response: {
        OrderChange: {
          changeId: `ch-${world.bookingId}`,
          originalBookingId: world.bookingId,
          newBookingId: world.bookingId,
          newConfirmationNumber: world.confirmation,
          status,
          message: status === "SUCCESS" ? "Changed" : "Change refused",
          failureReason: status === "SUCCESS" ? null : "Change not permitted",
          priceDifference: difference,
          currency: "USD",
        },
      },
    },
  };
}

export function baggage(world: World, status: string, total: string): Json {
  const unit = world.baggageType === "SPORTS_EQUIPMENT" ? "150" : "35";
  return {
    IATA_OrderViewRS: {
      Response: {
        Baggage: {
          baggageOrderId: `bag-${world.bookingId}`,
          bookingId: world.bookingId,
          confirmationNumber: world.confirmation,
          passengerId: "pax-1",
          status,
          message: status === "SUCCESS" ? "Baggage purchased" : "Baggage refused",
          failureReason: status === "SUCCESS" ? null : "Unsupported bag",
          totalAmount: total,
          currency: "USD",
          paymentStatus: "PAID",
          baggageItems: [{ description: world.baggageType, quantity: world.bags, unitPrice: unit, totalPrice: total }],
        },
      },
    },
  };
}

export function ndcError(reason: string): Json {
  return { IATA_OrderViewRS: { Error: { DescText: reason } } };
}
