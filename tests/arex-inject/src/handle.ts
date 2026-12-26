import type { Context, Decision, Json, Operation } from "@softprobe/inject/playwright";
import { baggage, change, ndcError, orderView, payment, refund, shopping } from "./payloads";
import type { World } from "./world";

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : null;
}

function text(value: unknown, path: string[]): string | null {
  let current: unknown = value;
  for (const key of path) {
    const node = record(current);
    if (!node || !(key in node)) return null;
    current = node[key];
  }
  return typeof current === "string" ? current : null;
}

function wrong(ctx: Context, reason: string): Decision {
  return ctx.fail(reason);
}

function check(ctx: Context, world: World): Decision | null {
  const json = ctx.call.json;
  switch (ctx.operation) {
    case "search":
    case "reshop":
      if (text(json, ["IATA_AirShoppingRQ", "Request", "FlightCriteria", "OriginDestCriteria", "OriginDepCriteria", "IATA_LocationCode"]) !== "LHR") {
        return wrong(ctx, "Search origin is not LHR");
      }
      return null;
    case "price":
      if (!text(json, ["IATA_OfferPriceRQ", "Request", "PricedOffer", "OfferRefID"])) return wrong(ctx, "Price request has no offer");
      return null;
    case "create":
      if (!text(json, ["IATA_OrderCreateRQ", "Request", "CreateOrder", "AcceptSelectedQuotedOfferList", "SelectedPricedOffer", "OfferRefID"])) {
        return wrong(ctx, "Create request has no offer");
      }
      return null;
    case "booked":
      if (text(json, ["eventType"]) !== "BOOKING_CONFIRMED") return wrong(ctx, "Booking notice has the wrong event");
      return null;
    case "authorize":
      if (text(json, ["bookingId"]) !== world.bookingId) return wrong(ctx, "Authorization booking does not match this attempt");
      if (text(json, ["paymentMethod"]) !== world.paymentMethod) return wrong(ctx, "Authorization method does not match the selected method");
      return null;
    case "issue":
      if (text(json, ["_ndcChangeType"]) !== "payment") return wrong(ctx, "Issue call is not a payment order change");
      if (text(json, ["IATA_OrderChangeRQ", "Request", "OrderChange", "Order", "OrderID"]) !== world.bookingId) {
        return wrong(ctx, "Issue order does not match this attempt");
      }
      return null;
    case "ticketed":
      if (text(json, ["eventType"]) !== "TICKET_ISSUED") return wrong(ctx, "Ticket notice has the wrong event");
      return null;
    case "retrieve":
      if (text(json, ["IATA_OrderRetrieveRQ", "Request", "OrderValidationFilterCriteria", "BookingRefID"]) !== world.confirmation) {
        return wrong(ctx, "Lookup confirmation does not match this attempt");
      }
      return null;
    case "refund":
      if (text(json, ["IATA_OrderCancelRQ", "Request", "Order", "OrderID"]) !== world.bookingId) return wrong(ctx, "Refund order does not match this attempt");
      return null;
    case "change":
      if (text(json, ["IATA_OrderChangeRQ", "Request", "OrderChange", "OriginalBookingID"]) !== world.bookingId) {
        return wrong(ctx, "Change order does not match this attempt");
      }
      if (text(json, ["_ndcChangeType"]) !== null) return wrong(ctx, "Change call carried a payment or baggage marker");
      return null;
    case "services":
      if (text(json, ["IATA_ServiceListRQ", "Request", "Order", "OrderID"]) !== world.bookingId) return wrong(ctx, "Service list order does not match this attempt");
      return null;
    case "baggage":
      if (text(json, ["_ndcChangeType"]) !== "baggage") return wrong(ctx, "Baggage call is not a baggage order change");
      if (text(json, ["IATA_OrderChangeRQ", "Request", "OrderChange", "bookingId"]) !== world.bookingId) {
        return wrong(ctx, "Baggage order does not match this attempt");
      }
      if (world.effect === "double") {
        const bags = record(record(record(record(json)?.IATA_OrderChangeRQ)?.Request)?.OrderChange)?.AdditionalBags;
        if (bags !== 2) return wrong(ctx, "Baggage quantity did not reach the airline");
      }
      if (world.effect === "sports" && text(json, ["IATA_OrderChangeRQ", "Request", "OrderChange", "equipmentType"]) !== "GOLF") {
        return wrong(ctx, "Golf equipment did not reach the airline");
      }
      return null;
  }
}

function normal(ctx: Context, world: World): Decision {
  switch (ctx.operation) {
    case "search":
    case "reshop":
      return ctx.reply(200, shopping(world, world.effect === "sample" ? "150" : "100"));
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
  if (effect === "notFound") return ctx.reply(200, ndcError("Record not found"));
  if (effect === "surname") return ctx.reply(200, ndcError("Passenger name does not match"));
  if (effect === "undelivered") return ctx.reply(200, { messageId: "msg-failed", delivered: false });
  if (effect === "declined" && ctx.operation === "authorize") return ctx.reply(200, { authorizationId: "auth-declined", status: "DECLINED", bookingId: world.bookingId });
  if (effect === "declined" && ctx.operation === "issue") return ctx.reply(200, payment(world, "FAILED", "108"));
  if (effect === "blankId") return ctx.reply(200, { authorizationId: "   ", status: "AUTHORIZED", bookingId: world.bookingId });
  if (effect === "missingId") return ctx.reply(200, { status: "AUTHORIZED", bookingId: world.bookingId });
  if (effect === "invalidAmount" && ctx.operation === "create") {
    const body = orderView(world, "CONFIRMED", "PENDING") as { IATA_OrderViewRS: { Response: { Order: { PaymentInfo: { amount: string } } } } };
    body.IATA_OrderViewRS.Response.Order.PaymentInfo.amount = "not-a-number";
    return ctx.reply(200, body as unknown as Json);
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
    return ctx.reply(200, sample);
  }
  return normal(ctx, world);
}

export function handle(world: World, ctx: Context): Decision {
  const mismatch = check(ctx, world);
  if (mismatch) return mismatch;
  if (ctx.operation === world.target) return targeted(ctx, world);
  return normal(ctx, world);
}

export function outcomeFor(effect: World["effect"], attempt = 1): number | "timeout" {
  if (effect === "timeout") return "timeout";
  if (effect === "retry" && attempt === 1) return 503;
  if (typeof effect === "number") return effect;
  return 200;
}

export const ALL_TARGETS: Record<Operation, { entry: string; service: "airline" | "payment" | "notification"; path: string }> = {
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
