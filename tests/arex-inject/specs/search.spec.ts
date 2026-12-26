import { expect } from "@playwright/test";
import { openDetail, search } from "../src/browser";
import { outcomeFor } from "../src/handle";
import { test, verify } from "../src/run";
import { freshWorld } from "../src/world";

test("S01 normal search shows DA100 and USD108", async ({ page, start }) => {
  const world = freshWorld("search", "normal");
  const run = await start(world, "search");
  await search(page, world);
  await expect(page.locator("#flightList .flight-card")).toHaveCount(1);
  await expect(page.locator("#flightList")).toContainText("DA100");
  await openDetail(page);
  await expect(page.locator("#flightOptions .h3")).toHaveText("USD108");
  await verify(run, [["search", 200]]);
});

test("S02 two flights show distinct numbers", async ({ page, start }) => {
  const world = freshWorld("search", "twoFlights");
  const run = await start(world, "search");
  await search(page, world);
  await expect(page.locator("#flightList .flight-card")).toHaveCount(2);
  await expect(page.locator("#flightList .flight-card")).toContainText(["DA100", "DA200"]);
  await verify(run, [["search", 200]]);
});

test("S03 Standard and Flex have different totals", async ({ page, start }) => {
  const world = freshWorld("search", "twoFares");
  const run = await start(world, "search");
  await search(page, world);
  await openDetail(page);
  const fares = page.locator("#flightOptions .fare-option");
  await expect(fares).toContainText(["Standard", "Flex"]);
  await expect(fares.locator(".h3")).toHaveText(["USD108", "USD162"]);
  await verify(run, [["search", 200]]);
});

test("S04 calendar highlights the departure date", async ({ page, start }) => {
  const world = freshWorld("search", "calendar");
  const run = await start(world, "search");
  await search(page, world);
  await expect(page.locator("#dateNavigation .date-item.selected")).toContainText(world.date);
  await verify(run, [["search", 200]]);
});

test("S05 empty inventory renders zero flights", async ({ page, start }) => {
  const world = freshWorld("search", "empty");
  const run = await start(world, "search");
  const errors: string[] = [];
  page.on("pageerror", error => errors.push(error.message));
  await search(page, world);
  await page.waitForURL("**/list.html");
  const results = await page.evaluate(() => sessionStorage.getItem("searchResults"));
  expect(JSON.parse(results ?? "null")).toMatchObject({ flights: [] });
  await verify(run, [["search", 200]]);
  await expect.soft(page.locator("#resultCount")).toHaveText("0 results");
  expect(errors).toEqual([]);
});

const failures = [
  ["S06", 401], ["S07", 403], ["S08", 429], ["S09", 503], ["S10", "timeout"],
  ["S11", "badJson"], ["S12", "missing"], ["S13", "soldOut"],
] as const;

for (const [id, effect] of failures) {
  test(`${id} search failure ${effect} keeps the form available`, async ({ page, start }) => {
    const world = freshWorld("search", effect);
    const run = await start(world, "search");
    const response = await search(page, world, 400);
    const failure = await response.json();
    expect(failure.error).toBe("Flight search failed");
    if (effect === "soldOut") expect(failure.message).toContain("Sold out");
    if (effect === "missing") expect(failure.message).toContain("Invalid AirShoppingRS");
    await expect(page.locator("#searchForm")).toBeVisible();
    await verify(run, [["search", outcomeFor(effect)]]);
  });
}

test("S14 second search succeeds in a fresh trace", async ({ page, start }) => {
  const world = freshWorld("search", "retry");
  const run = await start(world, "search");
  await search(page, world, 400);
  await search(page, world);
  await expect(page.locator("#flightList")).toContainText("DA100");
  await verify(run, [["search", 503], ["search", 200]]);
});

test("S15 editing a copy of the USD100 sample yields USD162 after tax", async ({ page, start }) => {
  const world = freshWorld("search", "sample");
  const run = await start(world, "search");
  await search(page, world);
  await openDetail(page);
  await expect(page.locator("#flightOptions .h3")).toHaveText("USD162");
  await verify(run, [["search", 200]]);
});
