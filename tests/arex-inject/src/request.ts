import type { Context as Invocation } from "@softprobe/injection/playwright";
import { ALL_TARGETS, type Operation } from "./targets";
import type { World } from "./world";

type Context = Invocation<Operation>;

export function field(value: unknown, path: string): unknown {
  for (const key of path.split(".")) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

export function matchesRequest(ctx: Context, owner: string, world: World): boolean {
  if (ctx.sessionId !== owner || ctx.entry.method !== "POST" || ctx.entry.path !== ALL_TARGETS[ctx.operation].entry
    || ctx.call.method !== "POST" || ctx.call.bodyState !== "json") return false;
  const value = (path: string) => field(ctx.call.json, path);
  const change = (path: string) => value("IATA_OrderChangeRQ.Request.OrderChange." + path);
  switch (ctx.operation) {
    case "search":
    case "reshop": {
      const route = "IATA_AirShoppingRQ.Request.FlightCriteria.OriginDestCriteria.";
      return value(route + "OriginDepCriteria.IATA_LocationCode") === "LHR"
        && value(route + "DestArrivalCriteria.IATA_LocationCode") === "CDG"
        && value(route + "OriginDepCriteria.Date") === world.date;
    }
    case "price":
      return value("IATA_OfferPriceRQ.Request.PricedOffer.OfferRefID") === "offer-DA100"
        && value("IATA_OfferPriceRQ.Request.PricedOffer.OfferItemRefID") === "fare-standard";
    case "create": {
      const offer = "IATA_OrderCreateRQ.Request.CreateOrder.AcceptSelectedQuotedOfferList.SelectedPricedOffer.";
      return value(offer + "OfferRefID") === "offer-DA100"
        && value(offer + "SelectedOfferItem.0.OfferItemRefID") === "fare-standard";
    }
    case "booked":
    case "ticketed":
      return value("eventType") === (ctx.operation === "booked" ? "BOOKING_CONFIRMED" : "TICKET_ISSUED")
        && value("bookingId") === world.bookingId && value("confirmationNumber") === world.confirmation;
    case "authorize":
      return value("bookingId") === world.bookingId && value("paymentMethod") === world.paymentMethod
        && value("amount") === 108 && value("currency") === "USD"
        && ctx.call.present.includes("cardLast4") === (world.paymentMethod === "CREDIT_CARD")
        && value("cardLast4") === undefined;
    case "issue":
      return value("_ndcChangeType") === "payment" && change("Order.OrderID") === world.bookingId
        && change("PaymentFunctions.0.PaymentMethod") === world.paymentMethod
        && change("PaymentFunctions.0.Amount") === 108 && change("PaymentFunctions.0.Currency") === "USD";
    case "retrieve":
      return value("IATA_OrderRetrieveRQ.Request.OrderValidationFilterCriteria.BookingRefID") === world.confirmation;
    case "refund":
      return value("IATA_OrderCancelRQ.Request.Order.OrderID") === world.bookingId
        && value("IATA_OrderCancelRQ.Request.Order.BookingRefID") === world.confirmation;
    case "change":
      return change("OriginalBookingID") === world.bookingId && value("_ndcChangeType") === undefined
        && change("SelectedOffer.OfferRefID") === "offer-DA200"
        && change("SelectedOffer.OfferItemRefID") === "fare-second";
    case "services":
      return value("IATA_ServiceListRQ.Request.Order.OrderID") === world.bookingId;
    case "baggage":
      return value("_ndcChangeType") === "baggage" && change("bookingId") === world.bookingId
        && change("AdditionalBags") === world.bags && change("BaggageType") === world.baggageType
        && (world.baggageType !== "SPORTS_EQUIPMENT" || change("equipmentType") === "GOLF");
  }
}
