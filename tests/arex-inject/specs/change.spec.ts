import { expect } from "@playwright/test";
import { lookup } from "../src/browser";
import { order } from "../src/db";
import { outcomeFor } from "../src/handle";
import { test, verify } from "../src/run";
import { freshWorld, LAST_NAME } from "../src/world";

test("C01 change modal only returns to search", async ({ page, start }) => {
  const world = freshWorld("retrieve", "changeLink");
  const run = await start(world, "change");
  const submissions: string[] = [];
  page.on("request", request => {
    if (new URL(request.url()).pathname === "/api/flights/change") submissions.push(request.method());
  });
  await lookup(page, world);
  await page.getByRole("button", { name: "Change Flight" }).click();
  await page.getByRole("link", { name: "Search New Flights" }).click();
  await expect(page.locator("#searchForm")).toBeVisible();
  expect(submissions).toEqual([]);
  await verify(run, [["retrieve", 200]]);
});

const changes = [
  ["C02", "change", "normal", 200],
  ["C03", "change", "noCities", 200],
  ["C04", "change", "denied", 200],
  ["C05", "reshop", "timeout", 400],
  ["C06", "reshop", "badJson", 400],
  ["C07", "change", "timeout", 400],
  ["C08", "change", "invalidAmount", 400],
] as const;

for (const [id, target, effect, status] of changes) {
  test(`${id} ${target} ${effect} after order lookup`, async ({ page, start }) => {
    const world = freshWorld(target, effect);
    const run = await start(world, "change");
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
      ...(effect === "noCities" ? {} : { newDepartureCity: "LHR", newArrivalCity: "CDG", newDepartureDate: world.date }),
    });
    expect(response.status).toBe(status);
    const changed = effect === "normal" || effect === "noCities";
    if (changed) {
      expect(response.json).toMatchObject({ status: "SUCCESS", originalBookingId: world.bookingId, priceDifference: 20 });
    } else if (effect === "denied") {
      expect(response.json).toMatchObject({ status: "FAILED", failureReason: "Change not permitted" });
    } else {
      expect(response.json).toMatchObject({ error: "Flight change failed" });
    }
    expect(await order(world.bookingId)).toMatchObject(changed
      ? { flight_id: "offer-DA200", fare_id: "fare-second" } : original);
    if (target === "reshop") {
      await verify(run, [["retrieve", 200], ["reshop", outcomeFor(effect)]]);
    } else if (effect === "noCities") {
      await verify(run, [["retrieve", 200], ["change", 200]]);
    } else {
      await verify(run, [["retrieve", 200], ["reshop", 200], ["change", outcomeFor(effect)]]);
    }
  });
}
