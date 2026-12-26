import { expect } from "@playwright/test";
import { lookup, refund } from "../src/browser";
import { order } from "../src/db";
import { outcomeFor } from "../src/handle";
import { test, verify } from "../src/run";
import { freshWorld } from "../src/world";

test("R01 refund deducts the fee and cancels the order", async ({ page, start }) => {
  const world = freshWorld("refund", "normal");
  const run = await start(world, "refund");
  await lookup(page, world);
  const response = await refund(page, 200);
  expect(await response.json()).toMatchObject({
    status: "SUCCESS", bookingId: world.bookingId, refundAmount: 108,
    cancellationFee: 8, netRefundAmount: 100, currency: "USD",
  });
  await expect(page.locator("#resultModalTitle")).toHaveText("Refund Request Successful");
  await expect(page.locator("#resultModalBody")).toContainText("Net Refund: USD 100");
  expect(await order(world.bookingId)).toMatchObject({ status: "CANCELLED", payment_status: "REFUNDED" });
  await verify(run, [["retrieve", 200], ["refund", 200]]);
});

const failures = [
  ["R02", "denied", "Fare is non-refundable"], ["R03", "notFound", "Record not found"],
  ["R04", "timeout", null], ["R05", "badJson", null], ["R06", "invalidAmount", null],
] as const;

for (const [id, effect, reason] of failures) {
  test(`${id} refund failure ${effect} keeps the paid order`, async ({ page, start }) => {
    const world = freshWorld("refund", effect);
    const run = await start(world, "refund");
    await lookup(page, world);
    const response = await refund(page, reason ? 200 : 400);
    expect(await response.json()).toMatchObject(reason
      ? { status: "FAILED", failureReason: reason }
      : { error: "Refund processing failed" });
    await expect(page.locator("#resultModalTitle")).toHaveText("Refund Request Failed");
    if (reason) await expect(page.locator("#resultModalBody")).toContainText(reason);
    expect(await order(world.bookingId)).toMatchObject({ status: "CONFIRMED", payment_status: "PAID" });
    await verify(run, [["retrieve", 200], ["refund", outcomeFor(effect)]]);
  });
}
