import type { Json } from "@softprobe/inject/playwright";
import type { World } from "./world";

function fare(id: string, brand: string, value: string): Json {
  return {
    OfferItemID: id,
    Price: { TotalAmount: { Value: value, CurCode: "USD" } },
    FareDetail: { CabinClass: "ECONOMY", FareBrand: brand },
  };
}

function offer(world: World, flight: string, fares: Json[], price: string): Json {
  return {
    Offer: {
      OfferID: `offer-${flight}`,
      OwnerCode: "DA",
      JourneyOverview: {
        FlightNumber: flight,
        Departure: { IATA_LocationCode: "LHR", CityName: "London", DateTime: `${world.date}T08:00:00` },
        Arrival: { IATA_LocationCode: "CDG", CityName: "Paris", DateTime: `${world.date}T10:15:00` },
      },
      OfferItem: fares.length ? fares : [fare("fare-standard", "Standard", price)],
    },
  };
}

export function shopping(world: World, price = "100"): Json {
  const offers: Json[] = [offer(world, "DA100", [fare("fare-standard", "Standard", price)], price)];
  if (world.effect === "twoFlights") offers.push(offer(world, "DA200", [fare("fare-second", "Standard", "120")], "120"));
  if (world.effect === "twoFares") {
    offers[0] = offer(world, "DA100", [fare("fare-standard", "Standard", "100"), fare("fare-flex", "Flex", "150")], "100");
  }
  if (world.effect === "empty") return { IATA_AirShoppingRS: { Response: { OffersGroup: { CarrierOffers: [] } } } };
  const response: Record<string, Json> = { OffersGroup: { CarrierOffers: offers } };
  if (world.effect === "calendar") {
    response.DataLists = { Summary: { totalResults: 1, datePrices: [{ date: world.date, minPrice: "108", selected: true }] } };
  }
  return { IATA_AirShoppingRS: { Response: response } };
}

export function orderView(world: World, status: string, paymentStatus: string): Json {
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

export function refund(world: World, status: string, amount: string): Json {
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
          failureReason: status === "SUCCESS" ? null : "Fare is non-refundable",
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
