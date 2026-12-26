import assert from "node:assert/strict";
import { expect, test } from "@playwright/test";
import { inject, type ExpectedAttempt } from "@softprobe/injection/playwright";
import { book, pay } from "../src/browser";
import { order, payments } from "../src/db";
import { assertReceipts, observe } from "../src/evidence";
import { authorization, orderView, payment, pricedOffer, shopping } from "../src/payloads";
import { matchesRequest } from "../src/request";
import { search, price, create, booked, authorize, issue, ticketed, type Operation } from "../src/targets";
import { freshWorld, type World } from "../src/world";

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

test("P01 card payment issues a ticket and saves one transaction", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(200, authorization(world));
        case "issue": return ctx.reply(200, payment(world, "SUCCESS", "108"));
        case "ticketed": return ctx.reply(200, { messageId: "msg-ticketed", delivered: true });
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "success");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
      { operation: "issue", attempt: 1, outcome: 200 },
      { operation: "ticketed", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "SUCCESS");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P02 Alipay payment issues a ticket and saves one transaction", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld({ paymentMethod: "ALIPAY" });
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(200, authorization(world));
        case "issue": return ctx.reply(200, payment(world, "SUCCESS", "108"));
        case "ticketed": return ctx.reply(200, { messageId: "msg-ticketed", delivered: true });
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "success");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
      { operation: "issue", attempt: 1, outcome: 200 },
      { operation: "ticketed", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "SUCCESS");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P03 WeChat payment issues a ticket and saves one transaction", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld({ paymentMethod: "WECHAT" });
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(200, authorization(world));
        case "issue": return ctx.reply(200, payment(world, "SUCCESS", "108"));
        case "ticketed": return ctx.reply(200, { messageId: "msg-ticketed", delivered: true });
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "success");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
      { operation: "issue", attempt: 1, outcome: 200 },
      { operation: "ticketed", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "SUCCESS");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P04 authorization 401 blocks ticket issuance", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(401, { error: "upstream" });
        case "issue": return ctx.fail("Unexpected issue after authorization rejection");
        case "ticketed": return ctx.fail("Unexpected ticket notification after authorization rejection");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 401 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P05 authorization 403 blocks ticket issuance", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(403, { error: "upstream" });
        case "issue": return ctx.fail("Unexpected issue after authorization rejection");
        case "ticketed": return ctx.fail("Unexpected ticket notification after authorization rejection");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 403 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P06 authorization 402 blocks ticket issuance", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(402, { error: "upstream" });
        case "issue": return ctx.fail("Unexpected issue after authorization rejection");
        case "ticketed": return ctx.fail("Unexpected ticket notification after authorization rejection");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 402 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
    await test.info().attach("pending", { body: world.bookingId, contentType: "text/plain" });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P07 authorization 429 blocks ticket issuance", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(429, { error: "upstream" });
        case "issue": return ctx.fail("Unexpected issue after authorization rejection");
        case "ticketed": return ctx.fail("Unexpected ticket notification after authorization rejection");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 429 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P08 authorization 503 blocks ticket issuance", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(503, { error: "upstream" });
        case "issue": return ctx.fail("Unexpected issue after authorization rejection");
        case "ticketed": return ctx.fail("Unexpected ticket notification after authorization rejection");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 503 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P09 authorization 504 blocks ticket issuance", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(504, { error: "upstream" });
        case "issue": return ctx.fail("Unexpected issue after authorization rejection");
        case "ticketed": return ctx.fail("Unexpected ticket notification after authorization rejection");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 504 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P10 authorization read timeout blocks ticket issuance", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.timeout("read");
        case "issue": return ctx.fail("Unexpected issue after authorization rejection");
        case "ticketed": return ctx.fail("Unexpected ticket notification after authorization rejection");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: "timeout" },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P11 declined authorization blocks ticket issuance", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize":
          return ctx.reply(200, { authorizationId: "auth-declined", status: "DECLINED", bookingId: world.bookingId });
        case "issue": return ctx.fail("Unexpected issue after authorization rejection");
        case "ticketed": return ctx.fail("Unexpected ticket notification after authorization rejection");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P12 blank authorization ID blocks ticket issuance", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize":
          return ctx.reply(200, { authorizationId: "   ", status: "AUTHORIZED", bookingId: world.bookingId });
        case "issue": return ctx.fail("Unexpected issue after authorization rejection");
        case "ticketed": return ctx.fail("Unexpected ticket notification after authorization rejection");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P13 missing authorization ID blocks ticket issuance", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(200, { status: "AUTHORIZED", bookingId: world.bookingId });
        case "issue": return ctx.fail("Unexpected issue after authorization rejection");
        case "ticketed": return ctx.fail("Unexpected ticket notification after authorization rejection");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P14 malformed authorization JSON blocks ticket issuance", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.raw(200, "{", "application/json");
        case "issue": return ctx.fail("Unexpected issue after authorization rejection");
        case "ticketed": return ctx.fail("Unexpected ticket notification after authorization rejection");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P15 retry after authorization 503 charges once", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize":
          if (ctx.attempt === 1) return ctx.reply(503, { error: "unavailable" });
          return ctx.reply(200, authorization(world));
        case "issue": return ctx.reply(200, payment(world, "SUCCESS", "108"));
        case "ticketed": return ctx.reply(200, { messageId: "msg-ticketed", delivered: true });
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    await checkPayment(world, "none");
    await pay(page, world, "success");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 503 },
      { operation: "authorize", attempt: 2, outcome: 200 },
      { operation: "issue", attempt: 1, outcome: 200 },
      { operation: "ticketed", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "SUCCESS");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P16 issue 401 writes no payment", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(200, authorization(world));
        case "issue": return ctx.reply(401, { error: "upstream" });
        case "ticketed": return ctx.fail("Unexpected ticket notification after issue failure");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
      { operation: "issue", attempt: 1, outcome: 401 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P17 issue 500 writes no payment", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(200, authorization(world));
        case "issue": return ctx.reply(500, { error: "upstream" });
        case "ticketed": return ctx.fail("Unexpected ticket notification after issue failure");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
      { operation: "issue", attempt: 1, outcome: 500 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P18 malformed issue JSON writes no payment", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(200, authorization(world));
        case "issue": return ctx.raw(200, "{", "application/json");
        case "ticketed": return ctx.fail("Unexpected ticket notification after issue failure");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
      { operation: "issue", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P19 invalid issue amount writes no payment", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(200, authorization(world));
        case "issue": return ctx.reply(200, payment(world, "SUCCESS", "not-a-number"));
        case "ticketed": return ctx.fail("Unexpected ticket notification after issue failure");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
      { operation: "issue", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "none");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P20 Arex reports an unexpected ticket notification after failed payment", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(200, authorization(world));
        case "issue": return ctx.reply(200, payment(world, "FAILED", "108"));
        case "ticketed": return ctx.reply(200, { messageId: "msg-ticketed", delivered: true });
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "failed");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
      { operation: "issue", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    await expect(run.verify(expected)).rejects.toMatchObject({
      verdict: "FAIL",
      message: "FAIL · ticketed#1 delivered 200 at index 6, expected 6 deliveries, saw 7",
    });
    assertReceipts(run.sessionId, run.history(), [
      ...expected,
      { operation: "ticketed", attempt: 1, outcome: 200 },
    ]);
    await checkPayment(world, "FAILED");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P21 ticket mail 503 keeps the paid order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(200, authorization(world));
        case "issue": return ctx.reply(200, payment(world, "SUCCESS", "108"));
        case "ticketed": return ctx.reply(503, { error: "upstream" });
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
      { operation: "issue", attempt: 1, outcome: 200 },
      { operation: "ticketed", attempt: 1, outcome: 503 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "SUCCESS");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P22 undelivered ticket mail keeps the paid order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(200, authorization(world));
        case "issue": return ctx.reply(200, payment(world, "SUCCESS", "108"));
        case "ticketed": return ctx.reply(200, { messageId: "msg-failed", delivered: false });
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
      { operation: "issue", attempt: 1, outcome: 200 },
      { operation: "ticketed", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "SUCCESS");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("P23 ticket mail timeout keeps the paid order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { search, price, create, booked, authorize, issue, ticketed },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "search": return ctx.reply(200, shopping(world));
        case "price": return ctx.reply(200, pricedOffer);
        case "create": return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
        case "booked": return ctx.reply(200, { messageId: "msg-booked", delivered: true });
        case "authorize": return ctx.reply(200, authorization(world));
        case "issue": return ctx.reply(200, payment(world, "SUCCESS", "108"));
        case "ticketed": return ctx.timeout("read");
      }
    },
  });
  try {
    await book(page, world);
    await pay(page, world, "error");
    const expected = [
      { operation: "search", attempt: 1, outcome: 200 },
      { operation: "price", attempt: 1, outcome: 200 },
      { operation: "create", attempt: 1, outcome: 200 },
      { operation: "booked", attempt: 1, outcome: 200 },
      { operation: "authorize", attempt: 1, outcome: 200 },
      { operation: "issue", attempt: 1, outcome: 200 },
      { operation: "ticketed", attempt: 1, outcome: "timeout" },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await checkPayment(world, "SUCCESS");
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});
