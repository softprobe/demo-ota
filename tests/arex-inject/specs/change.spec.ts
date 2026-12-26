import assert from "node:assert/strict";
import { expect, test } from "@playwright/test";
import { inject, type ExpectedAttempt } from "@softprobe/injection/playwright";
import { lookup } from "../src/browser";
import { order } from "../src/db";
import { assertReceipts, observe } from "../src/evidence";
import { change as changeResult, orderView, shopping } from "../src/payloads";
import { matchesRequest } from "../src/request";
import { retrieve, reshop, change, type Operation } from "../src/targets";
import { freshWorld, LAST_NAME } from "../src/world";

test("C01 change modal only returns to search", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, reshop, change },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "reshop": return ctx.fail("Unexpected search from change link");
        case "change": return ctx.fail("Unexpected change from link");
      }
    },
  });
  try {
    const submissions: string[] = [];
    page.on("request", request => {
      if (new URL(request.url()).pathname === "/api/flights/change") submissions.push(request.method());
    });
    await lookup(page, world);
    await page.getByRole("button", { name: "Change Flight" }).click();
    await page.getByRole("link", { name: "Search New Flights" }).click();
    await expect(page.locator("#searchForm")).toBeVisible();
    expect(submissions).toEqual([]);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("C02 change with cities checks inventory and updates the order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, reshop, change },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "reshop": return ctx.reply(200, shopping(world, { secondFlight: true }));
        case "change": return ctx.reply(200, changeResult(world, "SUCCESS", "20"));
      }
    },
  });
  try {
    await lookup(page, world);
    const original = { flight_id: "offer-DA100", fare_id: null };
    expect(await order(world.bookingId)).toMatchObject(original);
    const response = await run.post("/api/flights/change", {
      originalBookingId: world.bookingId,
      confirmationNumber: world.confirmation,
      passengerLastName: LAST_NAME,
      newFlightId: "offer-DA200",
      newFareId: "fare-second",
      changeReason: "PERSONAL_REASON",
      newDepartureCity: "LHR",
      newArrivalCity: "CDG",
      newDepartureDate: world.date,
    });
    journey.entries.push({ action: "api", path: "/api/flights/change", status: response.status });
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "reshop", attempt: 1, outcome: 200 },
      { operation: "change", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(response.status).toBe(200);
    expect(response.json).toMatchObject({ status: "SUCCESS", originalBookingId: world.bookingId, priceDifference: 20 });
    expect(await order(world.bookingId)).toMatchObject({ flight_id: "offer-DA200", fare_id: "fare-second" });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("C03 change without cities skips inventory and updates the order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, reshop, change },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "reshop": return ctx.fail("Unexpected search without a city pair");
        case "change": return ctx.reply(200, changeResult(world, "SUCCESS", "20"));
      }
    },
  });
  try {
    await lookup(page, world);
    const original = { flight_id: "offer-DA100", fare_id: null };
    expect(await order(world.bookingId)).toMatchObject(original);
    const response = await run.post("/api/flights/change", {
      originalBookingId: world.bookingId,
      confirmationNumber: world.confirmation,
      passengerLastName: LAST_NAME,
      newFlightId: "offer-DA200",
      newFareId: "fare-second",
      changeReason: "PERSONAL_REASON",
    });
    journey.entries.push({ action: "api", path: "/api/flights/change", status: response.status });
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "change", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(response.status).toBe(200);
    expect(response.json).toMatchObject({ status: "SUCCESS", originalBookingId: world.bookingId, priceDifference: 20 });
    expect(await order(world.bookingId)).toMatchObject({ flight_id: "offer-DA200", fare_id: "fare-second" });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("C04 refused change preserves the original flight", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, reshop, change },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "reshop": return ctx.reply(200, shopping(world, { secondFlight: true }));
        case "change": return ctx.reply(200, changeResult(world, "FAILED", "0"));
      }
    },
  });
  try {
    await lookup(page, world);
    const original = { flight_id: "offer-DA100", fare_id: null };
    expect(await order(world.bookingId)).toMatchObject(original);
    const response = await run.post("/api/flights/change", {
      originalBookingId: world.bookingId,
      confirmationNumber: world.confirmation,
      passengerLastName: LAST_NAME,
      newFlightId: "offer-DA200",
      newFareId: "fare-second",
      changeReason: "PERSONAL_REASON",
      newDepartureCity: "LHR",
      newArrivalCity: "CDG",
      newDepartureDate: world.date,
    });
    journey.entries.push({ action: "api", path: "/api/flights/change", status: response.status });
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "reshop", attempt: 1, outcome: 200 },
      { operation: "change", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(response.status).toBe(200);
    expect(response.json).toMatchObject({ status: "FAILED", failureReason: "Change not permitted" });
    expect(await order(world.bookingId)).toMatchObject(original);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("C05 inventory read timeout stops the change", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, reshop, change },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "reshop": return ctx.timeout("read");
        case "change": return ctx.fail("Unexpected change after inventory failure");
      }
    },
  });
  try {
    await lookup(page, world);
    const original = { flight_id: "offer-DA100", fare_id: null };
    expect(await order(world.bookingId)).toMatchObject(original);
    const response = await run.post("/api/flights/change", {
      originalBookingId: world.bookingId,
      confirmationNumber: world.confirmation,
      passengerLastName: LAST_NAME,
      newFlightId: "offer-DA200",
      newFareId: "fare-second",
      changeReason: "PERSONAL_REASON",
      newDepartureCity: "LHR",
      newArrivalCity: "CDG",
      newDepartureDate: world.date,
    });
    journey.entries.push({ action: "api", path: "/api/flights/change", status: response.status });
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "reshop", attempt: 1, outcome: "timeout" },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(response.status).toBe(400);
    expect(response.json).toMatchObject({ error: "Flight change failed" });
    expect(await order(world.bookingId)).toMatchObject(original);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("C06 malformed inventory JSON stops the change", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, reshop, change },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "reshop": return ctx.raw(200, "{", "application/json");
        case "change": return ctx.fail("Unexpected change after inventory failure");
      }
    },
  });
  try {
    await lookup(page, world);
    const original = { flight_id: "offer-DA100", fare_id: null };
    expect(await order(world.bookingId)).toMatchObject(original);
    const response = await run.post("/api/flights/change", {
      originalBookingId: world.bookingId,
      confirmationNumber: world.confirmation,
      passengerLastName: LAST_NAME,
      newFlightId: "offer-DA200",
      newFareId: "fare-second",
      changeReason: "PERSONAL_REASON",
      newDepartureCity: "LHR",
      newArrivalCity: "CDG",
      newDepartureDate: world.date,
    });
    journey.entries.push({ action: "api", path: "/api/flights/change", status: response.status });
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "reshop", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(response.status).toBe(400);
    expect(response.json).toMatchObject({ error: "Flight change failed" });
    expect(await order(world.bookingId)).toMatchObject(original);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("C07 change read timeout preserves the original flight", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, reshop, change },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "reshop": return ctx.reply(200, shopping(world, { secondFlight: true }));
        case "change": return ctx.timeout("read");
      }
    },
  });
  try {
    await lookup(page, world);
    const original = { flight_id: "offer-DA100", fare_id: null };
    expect(await order(world.bookingId)).toMatchObject(original);
    const response = await run.post("/api/flights/change", {
      originalBookingId: world.bookingId,
      confirmationNumber: world.confirmation,
      passengerLastName: LAST_NAME,
      newFlightId: "offer-DA200",
      newFareId: "fare-second",
      changeReason: "PERSONAL_REASON",
      newDepartureCity: "LHR",
      newArrivalCity: "CDG",
      newDepartureDate: world.date,
    });
    journey.entries.push({ action: "api", path: "/api/flights/change", status: response.status });
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "reshop", attempt: 1, outcome: 200 },
      { operation: "change", attempt: 1, outcome: "timeout" },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(response.status).toBe(400);
    expect(response.json).toMatchObject({ error: "Flight change failed" });
    expect(await order(world.bookingId)).toMatchObject(original);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("C08 invalid price difference preserves the original flight", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, reshop, change },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "reshop": return ctx.reply(200, shopping(world, { secondFlight: true }));
        case "change": return ctx.reply(200, changeResult(world, "SUCCESS", "not-a-number"));
      }
    },
  });
  try {
    await lookup(page, world);
    const original = { flight_id: "offer-DA100", fare_id: null };
    expect(await order(world.bookingId)).toMatchObject(original);
    const response = await run.post("/api/flights/change", {
      originalBookingId: world.bookingId,
      confirmationNumber: world.confirmation,
      passengerLastName: LAST_NAME,
      newFlightId: "offer-DA200",
      newFareId: "fare-second",
      changeReason: "PERSONAL_REASON",
      newDepartureCity: "LHR",
      newArrivalCity: "CDG",
      newDepartureDate: world.date,
    });
    journey.entries.push({ action: "api", path: "/api/flights/change", status: response.status });
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "reshop", attempt: 1, outcome: 200 },
      { operation: "change", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(response.status).toBe(400);
    expect(response.json).toMatchObject({ error: "Flight change failed" });
    expect(await order(world.bookingId)).toMatchObject(original);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});
