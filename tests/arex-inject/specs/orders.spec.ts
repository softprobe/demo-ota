import { expect, test } from "@playwright/test";
import { lookup } from "../src/browser";
import { order } from "../src/db";
import { outcomeFor } from "../src/handle";
import { expectOps, start } from "../src/run";
import { freshWorld, type Effect } from "../src/world";

test("Q01 paid booking shows the passenger and three actions", async ({ page }) => {
  const world = freshWorld("retrieve", "normal");
  const run = await start(page, world, "lookup");
  try {
    await lookup(page, world);
    await expect(page.locator("#orderConfirmation")).toHaveText(world.confirmation);
    await expect(page.getByText("Alex")).toBeVisible();
    await expect(page.getByRole("button", { name: "Request Refund" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Change Flight" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Purchase Baggage" })).toBeVisible();
    await run.verify(expectOps([["retrieve", 200]]));
  } finally {
    await run.stop();
  }
});

test("Q02 cancelled booking offers no actions", async ({ page }) => {
  const world = freshWorld("retrieve", "cancelled");
  const run = await start(page, world, "lookup");
  try {
    await lookup(page, world);
    await expect(page.locator("#orderStatus")).toHaveText("CANCELLED");
    await expect(page.getByRole("button", { name: "Request Refund" })).toHaveCount(0);
    await run.verify(expectOps([["retrieve", 200]]));
  } finally {
    await run.stop();
  }
});

test("Q03 changed booking offers baggage only", async ({ page }) => {
  const world = freshWorld("retrieve", "changed");
  const run = await start(page, world, "lookup");
  try {
    await lookup(page, world);
    await expect(page.getByRole("button", { name: "Purchase Baggage" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Request Refund" })).toHaveCount(0);
    await run.verify(expectOps([["retrieve", 200]]));
  } finally {
    await run.stop();
  }
});

test("Q04 unpaid booking shows PENDING", async ({ page }) => {
  const world = freshWorld("retrieve", "pending");
  const run = await start(page, world, "lookup");
  try {
    await lookup(page, world);
    await expect(page.getByText("PENDING")).toBeVisible();
    await run.verify(expectOps([["retrieve", 200]]));
  } finally {
    await run.stop();
  }
});

const lookupFailures: Array<[string, Effect, string]> = [
  ["Q05", "notFound", "Record not found"],
  ["Q06", 404, "Order not found"],
  ["Q07", 401, "Order not found"],
  ["Q08", "timeout", "Order not found"],
  ["Q09", "missing", "Order not found"],
  ["Q10", "surname", "Passenger name does not match"],
];

for (const [id, effect, message] of lookupFailures) {
  test(`${id} lookup failure shows no traveler data`, async ({ page }) => {
    const world = freshWorld("retrieve", effect);
    const run = await start(page, world, "lookup");
    try {
      await lookup(page, world, effect === "surname" ? "Wrong" : "Chen");
      await expect(page.locator(".alert-danger")).toBeVisible();
      if (id === "Q05" || id === "Q10") await expect(page.locator(".alert-danger")).toContainText(message);
      await expect(page.locator("#orderContainer")).toBeHidden();
      expect(await order(world.bookingId)).toBeNull();
      await run.verify(expectOps([["retrieve", outcomeFor(effect)]]));
    } finally {
      await run.stop();
    }
  });
}
