import { expect, test } from "@playwright/test";
import { book, openDetail, search } from "../src/browser";
import { order } from "../src/db";
import { outcomeFor } from "../src/handle";
import { expectOps, start } from "../src/run";
import { freshWorld, type Effect } from "../src/world";

async function reachBooking(page: import("@playwright/test").Page): Promise<void> {
  await search(page);
  await openDetail(page);
  await book(page);
}

test("B01 booking reaches payment with a pending order", async ({ page }) => {
  const world = freshWorld("create", "normal");
  const run = await start(page, world, "book");
  try {
    await reachBooking(page);
    await page.waitForURL("**/payment.html");
    await expect(page.getByText(world.confirmation)).toBeVisible();
    await expect(page.getByText("USD108")).toBeVisible();
    expect(await order(world.bookingId)).toMatchObject({ payment_status: "PENDING" });
    await run.verify(expectOps([["search", 200], ["price", 200], ["create", 200], ["booked", 200]]));
  } finally {
    await run.stop();
  }
});

const beforeCreate: Array<[string, string, Effect, Array<"search" | "price" | "create">]> = [
  ["B02", "price", "timeout", ["search", "price"]],
  ["B03", "price", "badJson", ["search", "price"]],
  ["B04", "price", "nullJson", ["search", "price"]],
  ["B05", "create", "expired", ["search", "price", "create"]],
  ["B06", "create", "missing", ["search", "price", "create"]],
  ["B07", "create", "badJson", ["search", "price", "create"]],
  ["B08", "create", "timeout", ["search", "price", "create"]],
  ["B09", "create", "invalidAmount", ["search", "price", "create"]],
];

for (const [id, target, effect, ops] of beforeCreate) {
  test(`${id} failed booking writes no order`, async ({ page }) => {
    const world = freshWorld(target, effect);
    const run = await start(page, world, "book");
    try {
      const dialog = page.waitForEvent("dialog");
      await reachBooking(page);
      expect((await dialog).message()).toContain("Booking failed");
      expect(await order(world.bookingId)).toBeNull();
      await run.verify(ops.map((operation) => ({
        operation,
        outcome: operation === target ? outcomeFor(effect) : 200,
      })));
    } finally {
      await run.stop();
    }
  });
}

const afterWrite: Array<[string, Effect]> = [
  ["B10", 401], ["B11", 503], ["B12", "undelivered"], ["B13", "timeout"], ["B14", "badJson"],
];

for (const [id, effect] of afterWrite) {
  test(`${id} notification failure keeps the pending order`, async ({ page }) => {
    const world = freshWorld("booked", effect);
    const run = await start(page, world, "book");
    try {
      const dialog = page.waitForEvent("dialog");
      await reachBooking(page);
      expect((await dialog).message()).toContain("Booking failed");
      expect(await order(world.bookingId)).toMatchObject({ payment_status: "PENDING" });
      await run.verify(expectOps([
        ["search", 200], ["price", 200], ["create", 200], ["booked", outcomeFor(effect)],
      ]));
    } finally {
      await run.stop();
    }
  });
}
