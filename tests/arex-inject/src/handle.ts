import type { Context as Invocation, Decision } from "@softprobe/inject/playwright";
import { baggage, change, ndcError, orderView, payment, refund, shopping } from "./payloads";
import type { World } from "./world";

export const ALL_TARGETS = {
  search: { entry: "/api/flights/search", service: "airline", path: "/airshopping" },
  price: { entry: "/api/flights/book", service: "airline", path: "/offerprice" },
  create: { entry: "/api/flights/book", service: "airline", path: "/ordercreate" },
  booked: { entry: "/api/flights/book", service: "notification", path: "/v1/notifications/confirmation" },
  authorize: { entry: "/api/flights/payandissue", service: "payment", path: "/v1/payments/authorize" },
  issue: { entry: "/api/flights/payandissue", service: "airline", path: "/orderchange" },
  ticketed: { entry: "/api/flights/payandissue", service: "notification", path: "/v1/notifications/confirmation" },
  retrieve: { entry: "/api/flights/orders/query", service: "airline", path: "/orderretrieve" },
  refund: { entry: "/api/flights/refund/process", service: "airline", path: "/ordercancel" },
  reshop: { entry: "/api/flights/change", service: "airline", path: "/airshopping" },
  change: { entry: "/api/flights/change", service: "airline", path: "/orderchange" },
  services: { entry: "/api/flights/baggage/purchase", service: "airline", path: "/servicelist" },
  baggage: { entry: "/api/flights/baggage/purchase", service: "airline", path: "/orderchange" },
};

export type Operation = keyof typeof ALL_TARGETS;
type Context = Invocation<Operation>;

function field(value: unknown, path: string): unknown {
  for (const key of path.split(".")) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return undefined;
    value = (value as Record<string, unknown>)[key];
  }
  return value;
}

function matches(ctx: Context, world: World): boolean {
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
        && (world.effect !== "sports" || change("equipmentType") === "GOLF");
  }
}

function normal(ctx: Context, world: World): Decision {
  switch (ctx.operation) {
    case "search":
    case "reshop":
      return ctx.reply(200, shopping(world));
    case "price":
      return ctx.reply(200, { IATA_OfferPriceRS: { Response: { PricedOffer: { OfferID: "offer-DA100" } } } });
    case "create":
      return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
    case "booked":
    case "ticketed":
      return ctx.reply(200, { messageId: `msg-${ctx.operation}`, delivered: true });
    case "authorize":
      return ctx.reply(200, { authorizationId: `auth-${world.bookingId}`, status: "AUTHORIZED", bookingId: world.bookingId, amount: 108, currency: "USD" });
    case "issue":
      return ctx.reply(200, payment(world, "SUCCESS", "108"));
    case "retrieve": {
      const status = world.effect === "cancelled" ? "CANCELLED" : world.effect === "changed" ? "CHANGED" : "CONFIRMED";
      const paymentStatus = world.effect === "pending" ? "PENDING" : world.effect === "cancelled" ? "REFUNDED" : "PAID";
      return ctx.reply(200, orderView(world, status, paymentStatus));
    }
    case "refund":
      return ctx.reply(200, refund(world, "SUCCESS", "100"));
    case "change":
      return ctx.reply(200, change(world, "SUCCESS", "20"));
    case "services":
      return ctx.reply(200, { IATA_ServiceListRS: { Response: { Services: [] } } });
    case "baggage": {
      const total = world.effect === "sports" ? "150" : world.effect === "double" ? "70" : "35";
      return ctx.reply(200, baggage(world, "SUCCESS", total));
    }
  }
}

function targeted(ctx: Context, world: World): Decision {
  const effect = world.effect;
  if (effect === "retry" && ctx.attempt === 1) return ctx.reply(503, { error: "unavailable" });
  if (typeof effect === "number") return ctx.reply(effect, { error: "upstream" });
  if (effect === "timeout") return ctx.timeout("read");
  if (effect === "badJson") return ctx.raw(200, "{", "application/json");
  if (effect === "nullJson") return ctx.reply(200, null);
  if (effect === "missing") return ctx.reply(200, {});
  if (effect === "soldOut") return ctx.reply(200, { IATA_AirShoppingRS: { Error: { DescText: "Sold out" } } });
  if (effect === "expired") return ctx.reply(200, ndcError("Offer expired"));
  if (effect === "notFound" && ctx.operation === "refund") {
    return ctx.reply(200, refund(world, "FAILED", "0", "Record not found"));
  }
  if (effect === "notFound") return ctx.reply(200, ndcError("Record not found"));
  if (effect === "surname") return ctx.reply(200, ndcError("Passenger name does not match"));
  if (effect === "undelivered") return ctx.reply(200, { messageId: "msg-failed", delivered: false });
  if (effect === "declined" && ctx.operation === "authorize") return ctx.reply(200, { authorizationId: "auth-declined", status: "DECLINED", bookingId: world.bookingId });
  if (effect === "declined" && ctx.operation === "issue") return ctx.reply(200, payment(world, "FAILED", "108"));
  if (effect === "blankId") return ctx.reply(200, { authorizationId: "   ", status: "AUTHORIZED", bookingId: world.bookingId });
  if (effect === "missingId") return ctx.reply(200, { status: "AUTHORIZED", bookingId: world.bookingId });
  if (effect === "invalidAmount" && ctx.operation === "create") {
    const body = orderView(world, "CONFIRMED", "PENDING");
    body.IATA_OrderViewRS.Response.Order.PaymentInfo.amount = "not-a-number";
    return ctx.reply(200, body);
  }
  if (effect === "invalidAmount" && ctx.operation === "issue") return ctx.reply(200, payment(world, "SUCCESS", "not-a-number"));
  if (effect === "invalidAmount" && ctx.operation === "refund") return ctx.reply(200, refund(world, "SUCCESS", "not-a-number"));
  if (effect === "invalidAmount" && ctx.operation === "change") return ctx.reply(200, change(world, "SUCCESS", "not-a-number"));
  if (effect === "invalidAmount" && ctx.operation === "baggage") return ctx.reply(200, baggage(world, "SUCCESS", "not-a-number"));
  if (effect === "denied" && ctx.operation === "refund") return ctx.reply(200, refund(world, "FAILED", "0"));
  if (effect === "denied" && ctx.operation === "change") return ctx.reply(200, change(world, "FAILED", "0"));
  if (effect === "denied" && ctx.operation === "baggage") return ctx.reply(200, baggage(world, "FAILED", "0"));
  if (effect === "sample" && ctx.operation === "search") {
    const sample = ctx.sample("pinnedOffer");
    const path = "IATA_AirShoppingRS.Response.OffersGroup.CarrierOffers.0.Offer.OfferItem.0.Price.TotalAmount";
    const amount = field(sample, path);
    if (!amount || typeof amount !== "object" || !("Value" in amount) || amount.Value !== "100") {
      return ctx.fail("Expected a pinned USD100 fare");
    }
    amount.Value = "150";
    if (field(ctx.sample("pinnedOffer"), path + ".Value") !== "100") return ctx.fail("Shared sample mutated");
    return ctx.reply(200, sample);
  }
  return normal(ctx, world);
}

export function handle(world: World, ctx: Context): Decision {
  if (ctx.entry.method !== "POST" || ctx.entry.path !== ALL_TARGETS[ctx.operation].entry
    || ctx.call.method !== "POST" || ctx.call.bodyState !== "json" || !matches(ctx, world)) {
    return ctx.fail("Unexpected entry or dependency fields for " + ctx.operation);
  }
  if (ctx.operation === world.target) return targeted(ctx, world);
  return normal(ctx, world);
}

export function outcomeFor(effect: World["effect"]): number | "timeout" {
  if (effect === "timeout") return "timeout";
  if (typeof effect === "number") return effect;
  return 200;
}
