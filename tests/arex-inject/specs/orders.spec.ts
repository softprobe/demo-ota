import { expect } from "@playwright/test";
import { lookup } from "../src/browser";
import { order } from "../src/db";
import { outcomeFor } from "../src/handle";
import { test, verify } from "../src/run";
import { freshWorld } from "../src/world";

const snapshots = [
  ["Q01", "normal", "CONFIRMED", "PAID", ["Request Refund", "Change Flight", "Purchase Baggage"]],
  ["Q02", "cancelled", "CANCELLED", "REFUNDED", []],
  ["Q03", "changed", "CHANGED", "PAID", ["Purchase Baggage"]],
  ["Q04", "pending", "CONFIRMED", "PENDING", undefined],
] as const;

for (const [id, effect, status, payment, actions] of snapshots) {
  test(`${id} lookup shows ${status} and ${payment}`, async ({ page, start }) => {
    const world = freshWorld("retrieve", effect);
    const run = await start(world, "lookup");
    await lookup(page, world);
    await expect(page.locator("#orderStatus")).toHaveText(status);
    await expect(page.locator("#paymentInfo .badge")).toHaveText(payment);
    if (actions) {
      const buttons = page.locator("#actionButtons button");
      await expect(buttons).toHaveCount(actions.length);
      if (actions.length) await expect(buttons).toHaveText([...actions]);
    }
    expect(await order(world.bookingId)).toMatchObject({
      confirmation_number: world.confirmation, status, payment_status: payment,
    });
    await verify(run, [["retrieve", 200]]);
  });
}

const failures = [
  ["Q05", "notFound", "Record not found"],
  ["Q06", 404, "404"],
  ["Q07", 401, "401"],
  ["Q08", "timeout", "Failed to query order"],
  ["Q09", "missing", "Invalid OrderViewRS"],
  ["Q10", "surname", "Passenger name does not match"],
] as const;

for (const [id, effect, message] of failures) {
  test(`${id} lookup failure ${effect} shows no traveler data`, async ({ page, start }) => {
    const world = freshWorld("retrieve", effect);
    const run = await start(world, "lookup");
    const response = await lookup(page, world, 400);
    expect(await response.json()).toMatchObject({ error: "Order query failed" });
    await expect(page.locator(".alert-danger")).toContainText(message);
    await expect(page.locator("#orderContainer")).toBeHidden();
    expect(await order(world.bookingId)).toBeNull();
    await verify(run, [["retrieve", outcomeFor(effect)]]);
  });
}
