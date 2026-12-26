import { expect, test } from "@playwright/test";
import { buyBag, lookup } from "../src/browser";
import { outcomeFor } from "../src/handle";
import { expectOps, start } from "../src/run";
import { freshWorld, type Effect } from "../src/world";

const successes: Array<[string, Effect, string]> = [
  ["G01", "normal", "USD 35"],
  ["G02", "double", "USD 70"],
  ["G03", "sports", "USD 150"],
];

for (const [id, effect, total] of successes) {
  test(`${id} baggage purchase shows the item and total`, async ({ page }) => {
    const world = freshWorld("baggage", effect);
    const run = await start(page, world, "baggage");
    try {
      await lookup(page, world);
      await buyBag(page, world);
      await expect(page.getByText("Baggage Purchase Successful")).toBeVisible();
      await expect(page.getByText(total)).toBeVisible();
      await run.verify(expectOps([["retrieve", 200], ["services", 200], ["baggage", 200]]));
    } finally {
      await run.stop();
    }
  });
}

test("G04 unsupported bag shows the business rejection", async ({ page }) => {
  const world = freshWorld("baggage", "denied");
  const run = await start(page, world, "baggage");
  try {
    await lookup(page, world);
    await buyBag(page, world);
    await expect(page.getByText("Unsupported bag")).toBeVisible();
    await run.verify(expectOps([["retrieve", 200], ["services", 200], ["baggage", 200]]));
  } finally {
    await run.stop();
  }
});

const baggageFailures: Array<[string, string, Effect]> = [
  ["G05", "services", "timeout"],
  ["G06", "services", "badJson"],
  ["G07", "baggage", "timeout"],
  ["G08", "baggage", "badJson"],
  ["G09", "baggage", "invalidAmount"],
];

for (const [id, target, effect] of baggageFailures) {
  test(`${id} baggage failure shows no purchase receipt`, async ({ page }) => {
    const world = freshWorld(target, effect);
    const run = await start(page, world, "baggage");
    try {
      await lookup(page, world);
      await buyBag(page, world);
      await expect(page.getByText("Baggage Purchase Successful")).toHaveCount(0);
      const expected = target === "services"
        ? expectOps([["retrieve", 200], ["services", outcomeFor(effect)]])
        : expectOps([["retrieve", 200], ["services", 200], ["baggage", outcomeFor(effect)]]);
      await run.verify(expected);
    } finally {
      await run.stop();
    }
  });
}
