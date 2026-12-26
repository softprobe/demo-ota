import assert from "node:assert/strict";
import { expect, test } from "@playwright/test";
import { inject, type ExpectedAttempt } from "@softprobe/inject/playwright";
import { openDetail, search as searchFlights } from "../src/browser";
import { assertReceipts, observe } from "../src/evidence";
import { shopping } from "../src/payloads";
import { field, matchesRequest } from "../src/request";
import { search, type Operation } from "../src/targets";
import { freshWorld } from "../src/world";

test("S01 search shows DA100 and USD108", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, shopping(world));
    },
  });
  try {
    await searchFlights(page, world);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#flightList .flight-card")).toHaveCount(1);
    await expect(page.locator("#flightList")).toContainText("DA100");
    await openDetail(page);
    await expect(page.locator("#flightOptions .h3")).toHaveText("USD108");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S02 two flights show distinct numbers", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, shopping(world, { secondFlight: true }));
    },
  });
  try {
    await searchFlights(page, world);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#flightList .flight-card")).toHaveCount(2);
    await expect(page.locator("#flightList .flight-card")).toContainText(["DA100", "DA200"]);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S03 Standard and Flex have different totals", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, shopping(world, { flexFare: true }));
    },
  });
  try {
    await searchFlights(page, world);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await openDetail(page);
    const fares = page.locator("#flightOptions .fare-option");
    await expect(fares).toContainText(["Standard", "Flex"]);
    await expect(fares.locator(".h3")).toHaveText(["USD108", "USD162"]);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S04 calendar highlights the departure date", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, shopping(world, { calendar: true }));
    },
  });
  try {
    await searchFlights(page, world);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#dateNavigation .date-item.selected")).toContainText(world.date);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S05 empty inventory returns zero flights", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, { IATA_AirShoppingRS: { Response: { OffersGroup: { CarrierOffers: [] } } } });
    },
  });
  try {
    const response = await searchFlights(page, world);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await response.json()).toMatchObject({ flights: [] });
    await page.waitForURL("**/list.html");
    const results = await page.evaluate(() => sessionStorage.getItem("searchResults"));
    expect(JSON.parse(results ?? "null")).toMatchObject({ flights: [] });
    journey.presentation.resultCount = await page.locator("#resultCount").allTextContents();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S06 search 401 keeps the form available", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(401, { error: "upstream" });
    },
  });
  try {
    const response = await searchFlights(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 401 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight search failed");
    await expect(page.locator("#searchForm")).toBeVisible();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S07 search 403 keeps the form available", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(403, { error: "upstream" });
    },
  });
  try {
    const response = await searchFlights(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 403 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight search failed");
    await expect(page.locator("#searchForm")).toBeVisible();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S08 search 429 keeps the form available", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(429, { error: "upstream" });
    },
  });
  try {
    const response = await searchFlights(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 429 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight search failed");
    await expect(page.locator("#searchForm")).toBeVisible();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S09 search 503 keeps the form available", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(503, { error: "upstream" });
    },
  });
  try {
    const response = await searchFlights(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 503 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight search failed");
    await expect(page.locator("#searchForm")).toBeVisible();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S10 search read timeout keeps the form available", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.timeout("read");
    },
  });
  try {
    const response = await searchFlights(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: "timeout" },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight search failed");
    await expect(page.locator("#searchForm")).toBeVisible();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S11 malformed search JSON keeps the form available", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.raw(200, "{", "application/json");
    },
  });
  try {
    const response = await searchFlights(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight search failed");
    await expect(page.locator("#searchForm")).toBeVisible();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S12 missing search envelope keeps the form available", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, {});
    },
  });
  try {
    const response = await searchFlights(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight search failed");
    expect(failure.message).toContain("Invalid AirShoppingRS");
    await expect(page.locator("#searchForm")).toBeVisible();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S13 sold out response keeps the form available", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, { IATA_AirShoppingRS: { Error: { DescText: "Sold out" } } });
    },
  });
  try {
    const response = await searchFlights(page, world, 400);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const failure = await response.json();
    expect(failure.error).toBe("Flight search failed");
    expect(failure.message).toContain("Sold out");
    await expect(page.locator("#searchForm")).toBeVisible();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S14 second search succeeds in a fresh trace", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      if (ctx.attempt === 1) return ctx.reply(503, { error: "unavailable" });
      return ctx.reply(200, shopping(world));
    },
  });
  try {
    await searchFlights(page, world, 400);
    await searchFlights(page, world);
    const expected = [
      { operation: "search", attempt: 1, outcome: 503 },
      { operation: "search", attempt: 2, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#flightList")).toContainText("DA100");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("S15 editing a copy of the USD100 sample yields USD162 after tax", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    samples: { pinnedOffer: shopping(world) },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      const sample = ctx.sample("pinnedOffer");
      const path = "IATA_AirShoppingRS.Response.OffersGroup.CarrierOffers.0.Offer.OfferItem.0.Price.TotalAmount";
      const amount = field(sample, path);
      if (!amount || typeof amount !== "object" || !("Value" in amount) || amount.Value !== "100") {
        return ctx.fail("Expected a pinned USD100 fare");
      }
      amount.Value = "150";
      if (field(ctx.sample("pinnedOffer"), path + ".Value") !== "100") return ctx.fail("Shared sample mutated");
      return ctx.reply(200, sample);
    },
  });
  try {
    await searchFlights(page, world);
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await openDetail(page);
    await expect(page.locator("#flightOptions .h3")).toHaveText("USD162");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});
