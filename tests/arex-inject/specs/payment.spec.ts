import { expect, test, type Page } from "@playwright/test";
import { book, openDetail, pay, search } from "../src/browser";
import { order, paymentCount } from "../src/db";
import { outcomeFor } from "../src/handle";
import { expectOps, start } from "../src/run";
import { freshWorld, type Effect } from "../src/world";

async function reachPayment(page: Page, world: ReturnType<typeof freshWorld>): Promise<void> {
  await search(page);
  await openDetail(page);
  await book(page);
  await pay(page, world);
}

const setup: Array<["search" | "price" | "create" | "booked", 200]> = [
  ["search", 200], ["price", 200], ["create", 200], ["booked", 200],
];

test("P01 card payment writes one paid row", async ({ page }) => {
  const world = freshWorld("authorize", "normal");
  const run = await start(page, world, "pay");
  try {
    await reachPayment(page, world);
    await expect(page.locator("#successArea")).toBeVisible();
    expect(await order(world.bookingId)).toMatchObject({ payment_status: "PAID" });
    expect(await paymentCount(world.bookingId)).toBe(1);
    await run.verify(expectOps([...setup, ["authorize", 200], ["issue", 200], ["ticketed", 200]]));
  } finally {
    await run.stop();
  }
});

for (const [id, effect] of [["P02", "alipay"], ["P03", "wechat"]] as Array<[string, Effect]>) {
  test(`${id} alternate method reaches authorization and issue`, async ({ page }) => {
    const world = freshWorld("authorize", effect);
    const run = await start(page, world, "pay");
    try {
      await reachPayment(page, world);
      await expect(page.locator("#successArea")).toBeVisible();
      await run.verify(expectOps([...setup, ["authorize", 200], ["issue", 200], ["ticketed", 200]]));
    } finally {
      await run.stop();
    }
  });
}

const blocked: Array<[string, Effect]> = [
  ["P04", 401], ["P05", 403], ["P06", 402], ["P07", 429], ["P08", 503], ["P09", 504],
  ["P10", "timeout"], ["P11", "declined"], ["P12", "blankId"], ["P13", "missingId"], ["P14", "badJson"],
];

for (const [id, effect] of blocked) {
  test(`${id} authorization failure leaves the order pending`, async ({ page }) => {
    const world = freshWorld("authorize", effect);
    const run = await start(page, world, "pay");
    try {
      const dialog = page.waitForEvent("dialog");
      await reachPayment(page, world);
      expect((await dialog).message()).toContain("Payment failed with status 400");
      await expect(page.getByRole("button", { name: "Pay Now" })).toBeEnabled();
      expect(await order(world.bookingId)).toMatchObject({ payment_status: "PENDING" });
      expect(await paymentCount(world.bookingId)).toBe(0);
      await run.verify(expectOps([...setup, ["authorize", outcomeFor(effect)]]));
    } finally {
      await run.stop();
    }
  });
}

test("P15 second payment attempt charges once", async ({ page }) => {
  const world = freshWorld("authorize", "retry");
  const run = await start(page, world, "pay");
  try {
    const first = page.waitForEvent("dialog");
    await reachPayment(page, world);
    await first;
    await pay(page, world);
    await expect(page.locator("#successArea")).toBeVisible();
    expect(await paymentCount(world.bookingId)).toBe(1);
    await run.verify([
      ...expectOps(setup),
      { operation: "authorize", outcome: 503, attempt: 1 },
      { operation: "authorize", outcome: 200, attempt: 2 },
      { operation: "issue", outcome: 200 },
      { operation: "ticketed", outcome: 200 },
    ]);
  } finally {
    await run.stop();
  }
});

const issueFailures: Array<[string, Effect]> = [
  ["P16", 401], ["P17", 500], ["P18", "badJson"], ["P19", "invalidAmount"],
];

for (const [id, effect] of issueFailures) {
  test(`${id} issue failure writes no payment`, async ({ page }) => {
    const world = freshWorld("issue", effect);
    const run = await start(page, world, "pay");
    try {
      const dialog = page.waitForEvent("dialog");
      await reachPayment(page, world);
      expect((await dialog).message()).toContain("Payment failed with status 400");
      expect(await paymentCount(world.bookingId)).toBe(0);
      await run.verify(expectOps([...setup, ["authorize", 200], ["issue", outcomeFor(effect)]]));
    } finally {
      await run.stop();
    }
  });
}

test("P20 failed payment must not send a ticket email", async ({ page }) => {
  const world = freshWorld("issue", "declined");
  const run = await start(page, world, "pay");
  try {
    await reachPayment(page, world);
    await run.verify(expectOps([...setup, ["authorize", 200], ["issue", 200]]));
  } finally {
    await run.stop();
  }
});

const ticketFailures: Array<[string, Effect]> = [["P21", 503], ["P22", "undelivered"], ["P23", "timeout"]];

for (const [id, effect] of ticketFailures) {
  test(`${id} ticket mail failure keeps the paid row`, async ({ page }) => {
    const world = freshWorld("ticketed", effect);
    const run = await start(page, world, "pay");
    try {
      const dialog = page.waitForEvent("dialog");
      await reachPayment(page, world);
      expect((await dialog).message()).toContain("Payment failed with status 400");
      expect(await order(world.bookingId)).toMatchObject({ payment_status: "PAID" });
      expect(await paymentCount(world.bookingId)).toBe(1);
      await run.verify(expectOps([...setup, ["authorize", 200], ["issue", 200], ["ticketed", outcomeFor(effect)]]));
    } finally {
      await run.stop();
    }
  });
}
