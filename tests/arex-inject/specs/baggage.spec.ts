import { expect } from "@playwright/test";
import { buyBag, lookup } from "../src/browser";
import { outcomeFor } from "../src/handle";
import { test, verify } from "../src/run";
import { freshWorld } from "../src/world";

const successes = [
  ["G01", "normal", 35], ["G02", "double", 70], ["G03", "sports", 150],
] as const;

for (const [id, effect, total] of successes) {
  test(`${id} ${effect} baggage receipt shows the item and USD ${total}`, async ({ page, start }) => {
    const world = freshWorld("baggage", effect);
    const run = await start(world, "baggage");
    await lookup(page, world);
    const response = await buyBag(page, world, 200);
    await verify(run, [["retrieve", 200], ["services", 200], ["baggage", 200]]);
    const receipt = await response.json();
    await test.info().attach("baggage", {
      body: JSON.stringify({
        itemCount: receipt.baggageItems?.length ?? 0,
        expectedQuantity: world.bags, expectedType: world.baggageType, status: receipt.status, total: receipt.totalAmount,
      }), contentType: "application/json",
    });
    expect.soft(receipt).toMatchObject({
      bookingId: world.bookingId, status: "SUCCESS", totalAmount: total, currency: "USD",
      baggageItems: [{ quantity: world.bags, description: world.baggageType, totalPrice: total }],
    });
    await Promise.all([
      expect.soft(page.locator("#resultModalTitle")).toHaveText("Baggage Purchase Successful"),
      expect.soft(page.locator("#resultModalBody li")).toContainText(world.baggageType),
      expect.soft(page.locator("#resultModalBody")).toContainText("Total Amount: USD " + total),
    ]);
    await test.info().attach("modal", {
      body: JSON.stringify({ title: await page.locator("#resultModalTitle").textContent(),
        rows: await page.locator("#resultModalBody li").count() }),
      contentType: "application/json",
    });
  });
}

const failures = [
  ["G04", "baggage", "denied"], ["G05", "services", "timeout"], ["G06", "services", "badJson"],
  ["G07", "baggage", "timeout"], ["G08", "baggage", "badJson"], ["G09", "baggage", "invalidAmount"],
] as const;

for (const [id, target, effect] of failures) {
  test(`${id} ${target} failure ${effect} shows no purchase receipt`, async ({ page, start }) => {
    const world = freshWorld(target, effect);
    const run = await start(world, "baggage");
    await lookup(page, world);
    const response = await buyBag(page, world, effect === "denied" ? 200 : 400);
    await expect(page.locator("#resultModalTitle")).toHaveText("Baggage Purchase Failed");
    if (effect === "denied") {
      expect(await response.json()).toMatchObject({ status: "FAILED", failureReason: "Unsupported bag" });
      await expect(page.locator("#resultModalBody")).toContainText("Unsupported bag");
    } else {
      expect(await response.json()).toMatchObject({ error: "Baggage purchase failed" });
    }
    await expect.soft(page.locator("#resultModalBody li")).toHaveCount(0);
    await verify(run, target === "services"
      ? [["retrieve", 200], ["services", outcomeFor(effect)]]
      : [["retrieve", 200], ["services", 200], ["baggage", outcomeFor(effect)]]);
  });
}
