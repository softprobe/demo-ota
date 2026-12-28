import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { expect, test, type APIRequestContext } from "@playwright/test";
import { inject, type ExpectedAttempt } from "@softprobe/injection/playwright";
import { search as searchFlights } from "../src/browser";
import { assertReceipts, observe } from "../src/evidence";
import { shopping } from "../src/payloads";
import { matchesRequest } from "../src/request";
import { search, type Operation } from "../src/targets";
import { freshWorld } from "../src/world";

// This request fixture has no association with either browser's injection scope.
async function independentSearch(request: APIRequestContext, date: string, headers = {}) {
  const response = await request.post("/api/flights/search", {
    headers, maxRedirects: 0,
    data: {
      fromCity: "LHR", toCity: "CDG", departureDate: date, tripType: "ONE_WAY",
      cabinClass: "ECONOMY", passengerInfo: { adults: 1, children: 0, infants: 0 },
    },
  });
  await test.info().attach("independent", {
    body: JSON.stringify({ action: Object.keys(headers).length ? "unmarked-api" : "unbound-api", path: "/api/flights/search", status: response.status() }),
    contentType: "application/json",
  });
  return response;
}

test("X01 concurrent owners and unbound traffic remain separate", async ({ page, context, browser, request, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected search request");
      return ctx.reply(200, shopping(world));
    },
  });
  try {
    const peer = await browser.newContext({ baseURL, serviceWorkers: "block" });
    try {
      const other = await peer.newPage();
      journey.watch(other);
      const second = await inject.start({
        context: peer,
        baseURL,
        targets: { search },
        handle(ctx) {
          if (!matchesRequest(ctx, second.sessionId, world)) return ctx.fail("Unexpected peer search request");
          return ctx.reply(401, { error: "upstream" });
        },
      });
      try {
        expect(run.sessionId).not.toBe(second.sessionId);
        const [, , baseline] = await Promise.all([
          searchFlights(page, world),
          searchFlights(other, world, 400),
          independentSearch(request, world.date),
        ]);
        const expected = [{ operation: "search", attempt: 1, outcome: 200 }] satisfies ExpectedAttempt<Operation>[];
        const peerExpected = [{ operation: "search", attempt: 1, outcome: 401 }] satisfies ExpectedAttempt<Operation>[];
        const [a, b] = await Promise.all([run.verify(expected), second.verify(peerExpected)]);
        assertReceipts(run.sessionId, a, expected);
        assertReceipts(second.sessionId, b, peerExpected);
        expect(a[0].traceId).not.toBe(b[0].traceId);
        expect(a[0].replayId).not.toBe(b[0].replayId);
        await expect(page.locator("#flightList")).toContainText("DA100");
        await expect(other.locator("#searchForm")).toBeVisible();
        expect(baseline.status()).toBe(200);
        expect(await baseline.json()).toMatchObject({ flights: [{ flightNumber: "CT900" }] });
      } finally {
        await second.stop().finally(() => journey.peers.push({ owner: second.sessionId, receipts: second.history() }));
      }
    } finally {
      await peer.close();
    }
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("X02 session baggage without replay context reaches the provider and preserves attempt one", async ({ page, context, request, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  let callbacks = 0;
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      callbacks++;
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected search request");
      return ctx.reply(200, shopping(world));
    },
  });
  try {
    const unmarkedTrace = randomBytes(16).toString("hex");
    const unmarked = await independentSearch(request, world.date, {
      baggage: "sp.session.id=" + run.sessionId,
      traceparent: `00-${unmarkedTrace}-${randomBytes(8).toString("hex")}-01`,
    });
    expect(unmarked.status()).toBe(200);
    expect(await unmarked.json()).toMatchObject({ flights: [{ flightNumber: "CT900" }] });
    expect(callbacks).toBe(0);
    expect(run.history()).toEqual([]);
    await searchFlights(page, world);
    const expected = [{ operation: "search", attempt: 1, outcome: 200 }] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(callbacks).toBe(1);
    expect(receipts[0].traceId).not.toBe(unmarkedTrace);
    await expect(page.locator("#flightList")).toContainText("DA100");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("X03 stop releases a browser and rebinding creates a fresh owner", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected search request");
      return ctx.reply(200, shopping(world));
    },
  });
  try {
    let firstTrace: string;
    try {
      await searchFlights(page, world);
      const expected = [{ operation: "search", attempt: 1, outcome: 200 }] satisfies ExpectedAttempt<Operation>[];
      const receipts = await run.verify(expected);
      assertReceipts(run.sessionId, receipts, expected);
      firstTrace = receipts[0].traceId;
      await expect(page.locator("#flightList")).toContainText("DA100");
    } finally {
      await run.stop();
    }
    await run.stop();

    await searchFlights(page, world);
    await expect(page.locator("#flightList")).toContainText("CT900");

    const second = await inject.start({
      context,
      baseURL,
      targets: { search },
      handle(ctx) {
        if (!matchesRequest(ctx, second.sessionId, world)) return ctx.fail("Unexpected rebound search request");
        return ctx.reply(401, { error: "upstream" });
      },
    });
    try {
      expect(second.sessionId).not.toBe(run.sessionId);
      await searchFlights(page, world, 400);
      const expected = [{ operation: "search", attempt: 1, outcome: 401 }] satisfies ExpectedAttempt<Operation>[];
      const receipts = await second.verify(expected);
      assertReceipts(second.sessionId, receipts, expected);
      expect(receipts[0].traceId).not.toBe(firstTrace);
    } finally {
      await second.stop().finally(() => journey.peers.push({ owner: second.sessionId, receipts: second.history() }));
    }
  } finally {
    await journey.attach(run.sessionId, run.history());
  }
});
