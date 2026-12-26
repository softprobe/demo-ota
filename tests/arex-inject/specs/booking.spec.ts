import { expect } from "@playwright/test";
import { book } from "../src/browser";
import { order, payments } from "../src/db";
import { outcomeFor } from "../src/handle";
import { test, verify } from "../src/run";
import { freshWorld } from "../src/world";

test("B01 booking reaches payment with a pending order", async ({ page, start }) => {
  const world = freshWorld("create", "normal");
  const run = await start(world, "book");
  await book(page, world);
  expect(await order(world.bookingId)).toMatchObject({
    payment_status: "PENDING", confirmation_number: world.confirmation,
    flight_id: "offer-DA100", fare_id: "fare-standard",
  });
  await verify(run, [["search", 200], ["price", 200], ["create", 200], ["booked", 200]]);
});

const failures = [
  ["B02", "price", "timeout"], ["B03", "price", "badJson"], ["B04", "price", "nullJson"],
  ["B05", "create", "expired"], ["B06", "create", "missing"], ["B07", "create", "badJson"],
  ["B08", "create", "timeout"], ["B09", "create", "invalidAmount"],
  ["B10", "booked", 401], ["B11", "booked", 503], ["B12", "booked", "undelivered"],
  ["B13", "booked", "timeout"], ["B14", "booked", "badJson"],
] as const;

for (const [id, target, effect] of failures) {
  test(`${id} ${target} failure ${effect} ${target === "booked" ? "keeps a pending order" : "writes no order"}`,
    async ({ page, start }) => {
      const world = freshWorld(target, effect);
      const run = await start(world, "book");
      const response = await book(page, world, 400);
      const failure = await response.json();
      expect(failure.error).toBe("Flight booking failed");
      if (effect === "expired") expect(failure.message).toContain("Offer expired");
      if (effect === "missing") expect(failure.message).toContain("Invalid OrderViewRS");
      const row = await order(world.bookingId);
      expect(await payments(world.bookingId)).toEqual([]);
      const outcome = outcomeFor(effect);
      if (target === "booked") {
        expect(row).toMatchObject({ payment_status: "PENDING", confirmation_number: world.confirmation });
        await verify(run, [["search", 200], ["price", 200], ["create", 200], ["booked", outcome]]);
      } else {
        expect(row).toBeNull();
        await verify(run, target === "price"
          ? [["search", 200], ["price", outcome]]
          : [["search", 200], ["price", 200], ["create", outcome]]);
      }
    });
}
