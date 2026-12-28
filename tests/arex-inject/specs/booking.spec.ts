import assert from "node:assert/strict";
import { expect, test } from "@playwright/test";
import { inject, type ExpectedAttempt } from "@softprobe/injection/playwright";
import { book } from "../src/browser";
import { order, payments } from "../src/db";
import { assertReceipts, observe } from "../src/evidence";
import { ndcError, orderView, pricedOffer, shopping } from "../src/payloads";
import { matchesRequest } from "../src/request";
import { search, price, create, booked, type Operation } from "../src/targets";
import { freshWorld } from "../src/world";

test("B01 booking reaches payment with a pending order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
      }
    },
  });
  try {
    await book(page, world);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await order(world.bookingId)).toMatchObject({
      payment_status: "PENDING", confirmation_number: world.confirmation,
      flight_id: "offer-DA100", fare_id: "fare-standard",
    });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("B02 price read timeout writes no order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.timeout("read");
        case "create": return ctx.fail("Unexpected order after price failure");
        case "booked": return ctx.fail("Unexpected confirmation after price failure");
      }
    },
  });
  try {
    const response = await book(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: "timeout" },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight booking failed");
    expect(await payments(world.bookingId)).toEqual([]);
    expect(await order(world.bookingId)).toBeNull();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("B03 malformed price JSON writes no order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.raw(200, "{", "application/json");
        case "create": return ctx.fail("Unexpected order after price failure");
        case "booked": return ctx.fail("Unexpected confirmation after price failure");
      }
    },
  });
  try {
    const response = await book(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight booking failed");
    expect(await payments(world.bookingId)).toEqual([]);
    expect(await order(world.bookingId)).toBeNull();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("B04 null price writes no order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, null);
        case "create": return ctx.fail("Unexpected order after price failure");
        case "booked": return ctx.fail("Unexpected confirmation after price failure");
      }
    },
  });
  try {
    const response = await book(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight booking failed");
    expect(await payments(world.bookingId)).toEqual([]);
    expect(await order(world.bookingId)).toBeNull();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("B05 expired offer writes no order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, ndcError("Offer expired"));
        case "booked": return ctx.fail("Unexpected confirmation after order failure");
      }
    },
  });
  try {
    const response = await book(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight booking failed");
    expect(failure.message).toContain("Offer expired");
    expect(await payments(world.bookingId)).toEqual([]);
    expect(await order(world.bookingId)).toBeNull();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("B06 missing order envelope writes no order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, {});
        case "booked": return ctx.fail("Unexpected confirmation after order failure");
      }
    },
  });
  try {
    const response = await book(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight booking failed");
    expect(failure.message).toContain("Invalid OrderViewRS");
    expect(await payments(world.bookingId)).toEqual([]);
    expect(await order(world.bookingId)).toBeNull();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("B07 malformed order JSON writes no order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.raw(200, "{", "application/json");
        case "booked": return ctx.fail("Unexpected confirmation after order failure");
      }
    },
  });
  try {
    const response = await book(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight booking failed");
    expect(await payments(world.bookingId)).toEqual([]);
    expect(await order(world.bookingId)).toBeNull();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("B08 order creation timeout writes no order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.timeout("read");
        case "booked": return ctx.fail("Unexpected confirmation after order failure");
      }
    },
  });
  try {
    const response = await book(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: "timeout" },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight booking failed");
    expect(await payments(world.bookingId)).toEqual([]);
    expect(await order(world.bookingId)).toBeNull();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("B09 invalid order amount writes no order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": {
          const body = orderView(world, "CONFIRMED", "PENDING");
          body.IATA_OrderViewRS.Response.Order.PaymentInfo.amount = "not-a-number";
          return ctx.reply(200, body);
        }
        case "booked": return ctx.fail("Unexpected confirmation after order failure");
      }
    },
  });
  try {
    const response = await book(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight booking failed");
    expect(await payments(world.bookingId)).toEqual([]);
    expect(await order(world.bookingId)).toBeNull();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("B10 booking confirmation 401 keeps a pending order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(401, { error: "upstream" });
      }
    },
  });
  try {
    const response = await book(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 401 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight booking failed");
    expect(await payments(world.bookingId)).toEqual([]);
    expect(await order(world.bookingId)).toMatchObject({
      payment_status: "PENDING", confirmation_number: world.confirmation,
    });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("B11 booking confirmation 503 keeps a pending order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(503, { error: "upstream" });
      }
    },
  });
  try {
    const response = await book(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 503 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight booking failed");
    expect(await payments(world.bookingId)).toEqual([]);
    expect(await order(world.bookingId)).toMatchObject({
      payment_status: "PENDING", confirmation_number: world.confirmation,
    });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("B12 undelivered booking confirmation keeps a pending order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-failed", delivered: false });
      }
    },
  });
  try {
    const response = await book(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight booking failed");
    expect(await payments(world.bookingId)).toEqual([]);
    expect(await order(world.bookingId)).toMatchObject({
      payment_status: "PENDING", confirmation_number: world.confirmation,
    });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("B13 booking confirmation timeout keeps a pending order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.timeout("read");
      }
    },
  });
  try {
    const response = await book(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: "timeout" },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight booking failed");
    expect(await payments(world.bookingId)).toEqual([]);
    expect(await order(world.bookingId)).toMatchObject({
      payment_status: "PENDING", confirmation_number: world.confirmation,
    });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("B14 malformed confirmation JSON keeps a pending order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.raw(200, "{", "application/json");
      }
    },
  });
  try {
    const response = await book(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight booking failed");
    expect(await payments(world.bookingId)).toEqual([]);
    expect(await order(world.bookingId)).toMatchObject({
      payment_status: "PENDING", confirmation_number: world.confirmation,
    });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});
