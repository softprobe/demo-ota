import { randomBytes } from "node:crypto";
import { expect, type APIRequestContext } from "@playwright/test";
import { search } from "../src/browser";
import { test, verify } from "../src/run";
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
    body: JSON.stringify({ action: Object.keys(headers).length ? "foreign-api" : "unbound-api", path: "/api/flights/search", status: response.status() }),
    contentType: "application/json",
  });
  return response;
}

test("X01 concurrent owners and unbound traffic remain separate", async ({ page, browser, request, start, baseURL }) => {
  const world = freshWorld("search", "normal");
  const peer = await browser.newContext({ baseURL, serviceWorkers: "block" });
  try {
    const other = await peer.newPage();
    const [first, second] = await Promise.all([
      start(world, "search"),
      start({ ...world, effect: 401 }, "search", other),
    ]);
    expect(first.sessionId).not.toBe(second.sessionId);
    const [, , baseline] = await Promise.all([
      search(page, world),
      search(other, world, 400),
      independentSearch(request, world.date),
    ]);
    await expect(page.locator("#flightList")).toContainText("DA100");
    await expect(other.locator("#searchForm")).toBeVisible();
    expect(baseline.status()).toBe(200);
    expect(await baseline.json()).toMatchObject({ flights: [{ flightNumber: "CT900" }] });
    const [a, b] = await Promise.all([verify(first, [["search", 200]]), verify(second, [["search", 401]])]);
    expect(a[0].traceId).not.toBe(b[0].traceId);
    await second.stop();
  } finally {
    await peer.close();
  }
});

test("X02 session baggage with an unadmitted trace cannot consume attempt one", async ({ page, request, start }) => {
  const world = freshWorld("search", "normal");
  const run = await start(world, "search");
  const foreignTrace = randomBytes(16).toString("hex");
  const foreign = await independentSearch(request, world.date, {
    baggage: "sp.session.id=" + run.sessionId,
    traceparent: `00-${foreignTrace}-${randomBytes(8).toString("hex")}-01`,
  });
  expect(foreign.status()).toBe(403);
  expect(run.history()).toEqual([]);
  await search(page, world);
  await expect(page.locator("#flightList")).toContainText("DA100");
  const [own] = await verify(run, [["search", 200]]);
  expect(own.traceId).not.toBe(foreignTrace);
});

test("X03 stop releases a browser and rebinding creates a fresh owner", async ({ page, start }) => {
  const world = freshWorld("search", "normal");
  const first = await start(world, "search");
  await search(page, world);
  await expect(page.locator("#flightList")).toContainText("DA100");
  const [before] = await verify(first, [["search", 200]]);
  await first.stop();
  await first.stop();

  await search(page, world);
  await expect(page.locator("#flightList")).toContainText("CT900");

  const second = await start({ ...world, effect: 401 }, "search");
  expect(second.sessionId).not.toBe(first.sessionId);
  await search(page, world, 400);
  const [after] = await verify(second, [["search", 401]]);
  expect(after.traceId).not.toBe(before.traceId);
});
