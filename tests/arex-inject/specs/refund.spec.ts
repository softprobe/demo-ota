import { expect, test } from "@playwright/test";
import { lookup, refund } from "../src/browser";
import { order } from "../src/db";
import { outcomeFor } from "../src/handle";
import { expectOps, start } from "../src/run";
import { freshWorld, type Effect } from "../src/world";

test("R01 successful refund cancels and refunds the order", async ({ page }) => {
  const world = freshWorld("refund", "normal");
  const run = await start(page, world, "refund");
  try {
    await lookup(page, world);
    await refund(page);
    await expect(page.getByText("Refund Request Successful")).toBeVisible();
    await expect(page.getByText("USD 100")).toBeVisible();
    expect(await order(world.bookingId)).toMatchObject({ status: "CANCELLED", payment_status: "REFUNDED" });
    await run.verify(expectOps([["retrieve", 200], ["refund", 200]]));
  } finally {
    await run.stop();
  }
});

const refundFailures: Array<[string, Effect]> = [
  ["R02", "denied"], ["R03", "notFound"], ["R04", "timeout"], ["R05", "badJson"], ["R06", "invalidAmount"],
];

for (const [id, effect] of refundFailures) {
  test(`${id} failed refund keeps the paid order`, async ({ page }) => {
    const world = freshWorld("refund", effect);
    const run = await start(page, world, "refund");
    try {
      await lookup(page, world);
      await refund(page);
      await expect(page.locator("#resultModal")).toBeVisible();
      expect(await order(world.bookingId)).toMatchObject({ payment_status: "PAID" });
      await run.verify(expectOps([["retrieve", 200], ["refund", outcomeFor(effect)]]));
    } finally {
      await run.stop();
    }
  });
}
