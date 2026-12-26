import assert from "node:assert/strict";
import { expect, test } from "@playwright/test";
import { inject, type ExpectedAttempt } from "@softprobe/injection/playwright";
import { lookup } from "../src/browser";
import { order } from "../src/db";
import { assertReceipts, observe } from "../src/evidence";
import { ndcError, orderView } from "../src/payloads";
import { matchesRequest } from "../src/request";
import { retrieve, type Operation } from "../src/targets";
import { freshWorld } from "../src/world";

test("Q01 confirmed paid lookup offers refund, change and baggage", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
    },
  });
  try {
    await lookup(page, world);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#orderStatus")).toHaveText("CONFIRMED");
    await expect(page.locator("#paymentInfo .badge")).toHaveText("PAID");
    await expect(page.locator("#actionButtons button")).toHaveText(["Request Refund", "Change Flight", "Purchase Baggage"]);
    expect(await order(world.bookingId)).toMatchObject({
      confirmation_number: world.confirmation, status: "CONFIRMED", payment_status: "PAID",
    });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("Q02 cancelled refunded lookup offers no actions", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, orderView(world, "CANCELLED", "REFUNDED"));
    },
  });
  try {
    await lookup(page, world);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#orderStatus")).toHaveText("CANCELLED");
    await expect(page.locator("#paymentInfo .badge")).toHaveText("REFUNDED");
    await expect(page.locator("#actionButtons button")).toHaveCount(0);
    expect(await order(world.bookingId)).toMatchObject({
      confirmation_number: world.confirmation, status: "CANCELLED", payment_status: "REFUNDED",
    });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("Q03 changed paid lookup offers baggage", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, orderView(world, "CHANGED", "PAID"));
    },
  });
  try {
    await lookup(page, world);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#orderStatus")).toHaveText("CHANGED");
    await expect(page.locator("#paymentInfo .badge")).toHaveText("PAID");
    await expect(page.locator("#actionButtons button")).toHaveText(["Purchase Baggage"]);
    expect(await order(world.bookingId)).toMatchObject({
      confirmation_number: world.confirmation, status: "CHANGED", payment_status: "PAID",
    });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("Q04 confirmed unpaid lookup stays pending", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, orderView(world, "CONFIRMED", "PENDING"));
    },
  });
  try {
    await lookup(page, world);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#orderStatus")).toHaveText("CONFIRMED");
    await expect(page.locator("#paymentInfo .badge")).toHaveText("PENDING");
    expect(await order(world.bookingId)).toMatchObject({
      confirmation_number: world.confirmation, status: "CONFIRMED", payment_status: "PENDING",
    });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("Q05 record not found rejects lookup without saving an order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, ndcError("Record not found"));
    },
  });
  try {
    const response = await lookup(page, world, 400);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await response.json()).toMatchObject({ error: "Order query failed" });
    expect(await order(world.bookingId)).toBeNull();
    journey.presentation.orderVisible = await page.locator("#orderContainer").isVisible();
    journey.presentation.alerts = await page.locator(".alert-danger").allTextContents();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("Q06 lookup 404 saves no order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(404, { error: "upstream" });
    },
  });
  try {
    const response = await lookup(page, world, 400);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 404 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await response.json()).toMatchObject({ error: "Order query failed" });
    expect(await order(world.bookingId)).toBeNull();
    journey.presentation.orderVisible = await page.locator("#orderContainer").isVisible();
    journey.presentation.alerts = await page.locator(".alert-danger").allTextContents();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("Q07 lookup 401 saves no order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(401, { error: "upstream" });
    },
  });
  try {
    const response = await lookup(page, world, 400);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 401 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await response.json()).toMatchObject({ error: "Order query failed" });
    expect(await order(world.bookingId)).toBeNull();
    journey.presentation.orderVisible = await page.locator("#orderContainer").isVisible();
    journey.presentation.alerts = await page.locator(".alert-danger").allTextContents();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("Q08 lookup read timeout saves no order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.timeout("read");
    },
  });
  try {
    const response = await lookup(page, world, 400);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: "timeout" },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await response.json()).toMatchObject({ error: "Order query failed" });
    expect(await order(world.bookingId)).toBeNull();
    journey.presentation.orderVisible = await page.locator("#orderContainer").isVisible();
    journey.presentation.alerts = await page.locator(".alert-danger").allTextContents();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("Q09 missing order envelope saves no order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, {});
    },
  });
  try {
    const response = await lookup(page, world, 400);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await response.json()).toMatchObject({ error: "Order query failed" });
    expect(await order(world.bookingId)).toBeNull();
    journey.presentation.orderVisible = await page.locator("#orderContainer").isVisible();
    journey.presentation.alerts = await page.locator(".alert-danger").allTextContents();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("Q10 passenger name mismatch saves no order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      return ctx.reply(200, ndcError("Passenger name does not match"));
    },
  });
  try {
    const response = await lookup(page, world, 400, "Wrong");
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await response.json()).toMatchObject({ error: "Order query failed" });
    expect(await order(world.bookingId)).toBeNull();
    journey.presentation.orderVisible = await page.locator("#orderContainer").isVisible();
    journey.presentation.alerts = await page.locator(".alert-danger").allTextContents();
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});
