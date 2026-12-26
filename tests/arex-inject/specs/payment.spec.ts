import { expect } from "@playwright/test";
import { book, pay } from "../src/browser";
import { order, payments } from "../src/db";
import { outcomeFor } from "../src/handle";
import { test, verify } from "../src/run";
import { freshWorld, type World } from "../src/world";

const booking: Array<["search" | "price" | "create" | "booked", 200]> = [
  ["search", 200], ["price", 200], ["create", 200], ["booked", 200],
];

async function checkPayment(world: World, status: "SUCCESS" | "FAILED" | "none") {
  expect(await order(world.bookingId)).toMatchObject({
    confirmation_number: world.confirmation,
    payment_status: status === "SUCCESS" ? "PAID" : "PENDING",
  });
  expect(await payments(world.bookingId)).toEqual(status === "none" ? [] : [{
    payment_id: "pay-" + world.bookingId,
    authorization_id: "auth-" + world.bookingId,
    transaction_id: "tx-" + world.bookingId,
    amount: "108.00", currency: "USD", payment_method: world.paymentMethod, status,
  }]);
}

for (const [id, effect] of [["P01", "normal"], ["P02", "alipay"], ["P03", "wechat"]] as const) {
  test(`${id} ${effect} payment issues one ticket and saves the transaction`, async ({ page, start }) => {
    const world = freshWorld("authorize", effect);
    const run = await start(world, "pay");
    await book(page, world);
    await pay(page, world, "success");
    await checkPayment(world, "SUCCESS");
    await verify(run, [...booking, ["authorize", 200], ["issue", 200], ["ticketed", 200]]);
  });
}

const blocked = [
  ["P04", 401], ["P05", 403], ["P06", 402], ["P07", 429], ["P08", 503], ["P09", 504],
  ["P10", "timeout"], ["P11", "declined"], ["P12", "blankId"], ["P13", "missingId"], ["P14", "badJson"],
] as const;

for (const [id, effect] of blocked) {
  test(`${id} authorization failure ${effect} blocks ticket issuance`, async ({ page, start }) => {
    const world = freshWorld("authorize", effect);
    const run = await start(world, "pay");
    await book(page, world);
    await pay(page, world, "error");
    await checkPayment(world, "none");
    await verify(run, [...booking, ["authorize", outcomeFor(effect)]]);
  });
}

test("P15 second payment attempt charges once", async ({ page, start }) => {
  const world = freshWorld("authorize", "retry");
  const run = await start(world, "pay");
  await book(page, world);
  await pay(page, world, "error");
  await checkPayment(world, "none");
  await pay(page, world, "success");
  await checkPayment(world, "SUCCESS");
  await verify(run, [...booking, ["authorize", 503], ["authorize", 200], ["issue", 200], ["ticketed", 200]]);
});

const issueFailures = [
  ["P16", 401], ["P17", 500], ["P18", "badJson"], ["P19", "invalidAmount"],
] as const;

for (const [id, effect] of issueFailures) {
  test(`${id} issue failure ${effect} writes no payment`, async ({ page, start }) => {
    const world = freshWorld("issue", effect);
    const run = await start(world, "pay");
    await book(page, world);
    await pay(page, world, "error");
    await checkPayment(world, "none");
    await verify(run, [...booking, ["authorize", 200], ["issue", outcomeFor(effect)]]);
  });
}

test("P20 failed payment must not send a ticket email", async ({ page, start }) => {
  const world = freshWorld("issue", "declined");
  const run = await start(world, "pay");
  await book(page, world);
  await pay(page, world, "failed");
  await checkPayment(world, "FAILED");
  await verify(run, [...booking, ["authorize", 200], ["issue", 200]]);
});

for (const [id, effect] of [["P21", 503], ["P22", "undelivered"], ["P23", "timeout"]] as const) {
  test(`${id} ticket mail failure ${effect} keeps the paid order`, async ({ page, start }) => {
    const world = freshWorld("ticketed", effect);
    const run = await start(world, "pay");
    await book(page, world);
    await pay(page, world, "error");
    await checkPayment(world, "SUCCESS");
    await verify(run, [...booking, ["authorize", 200], ["issue", 200], ["ticketed", outcomeFor(effect)]]);
  });
}
