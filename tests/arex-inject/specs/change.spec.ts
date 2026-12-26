import { expect, test } from "@playwright/test";
import { lookup } from "../src/browser";
import { order } from "../src/db";
import { outcomeFor } from "../src/handle";
import { expectOps, start } from "../src/run";
import { freshWorld, LAST_NAME, type Effect } from "../src/world";

function changeBody(world: ReturnType<typeof freshWorld>, cities: boolean) {
  return {
    originalBookingId: world.bookingId,
    confirmationNumber: world.confirmation,
    passengerLastName: LAST_NAME,
    newFlightId: "offer-DA200",
    newFareId: "fare-second",
    changeReason: "PERSONAL_REASON",
    ...(cities ? { newDepartureCity: "LHR", newArrivalCity: "CDG", newDepartureDate: world.date } : {}),
  };
}

test("C01 change modal only returns to search", async ({ page }) => {
  const world = freshWorld("retrieve", "changeLink");
  const run = await start(page, world, "lookup");
  try {
    await lookup(page, world);
    await page.getByRole("button", { name: "Change Flight" }).click();
    await page.getByRole("link", { name: "Search New Flights" }).click();
    await expect(page.locator("#searchForm")).toBeVisible();
    await run.verify(expectOps([["retrieve", 200]]));
  } finally {
    await run.stop();
  }
});

test("C02 change with cities updates flight and fare", async ({ page }) => {
  const world = freshWorld("change", "normal");
  const run = await start(page, world, "change");
  try {
    await lookup(page, world);
    const response = await run.post("/api/flights/change", changeBody(world, true));
    expect(response.status).toBe(200);
    expect(await order(world.bookingId)).toMatchObject({ flight_id: "offer-DA200", fare_id: "fare-second" });
    await run.verify(expectOps([["retrieve", 200], ["reshop", 200], ["change", 200]]));
  } finally {
    await run.stop();
  }
});

test("C03 change without cities skips shopping", async ({ page }) => {
  const world = freshWorld("change", "noCities");
  const run = await start(page, world, "change");
  try {
    await lookup(page, world);
    const response = await run.post("/api/flights/change", changeBody(world, false));
    expect(response.status).toBe(200);
    await run.verify(expectOps([["retrieve", 200], ["change", 200]]));
  } finally {
    await run.stop();
  }
});

test("C04 refused change keeps the original flight", async ({ page }) => {
  const world = freshWorld("change", "denied");
  const run = await start(page, world, "change");
  try {
    await lookup(page, world);
    const response = await run.post("/api/flights/change", changeBody(world, true));
    expect(response.status).toBe(200);
    expect(await order(world.bookingId)).toMatchObject({ flight_id: "offer-DA100" });
    await run.verify(expectOps([["retrieve", 200], ["reshop", 200], ["change", 200]]));
  } finally {
    await run.stop();
  }
});

const changeFailures: Array<[string, string, Effect, boolean]> = [
  ["C05", "reshop", "timeout", true],
  ["C06", "reshop", "badJson", true],
  ["C07", "change", "timeout", true],
  ["C08", "change", "invalidAmount", true],
];

for (const [id, target, effect, cities] of changeFailures) {
  test(`${id} failed change leaves the old flight`, async ({ page }) => {
    const world = freshWorld(target, effect);
    const run = await start(page, world, "change");
    try {
      await lookup(page, world);
      const response = await run.post("/api/flights/change", changeBody(world, cities));
      expect(response.status).toBe(400);
      expect(await order(world.bookingId)).toMatchObject({ flight_id: "offer-DA100" });
      const expected = target === "reshop"
        ? expectOps([["retrieve", 200], ["reshop", outcomeFor(effect)]])
        : expectOps([["retrieve", 200], ["reshop", 200], ["change", outcomeFor(effect)]]);
      await run.verify(expected);
    } finally {
      await run.stop();
    }
  });
}
