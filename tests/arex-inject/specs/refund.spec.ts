import assert from "node:assert/strict";
import { expect, test } from "@playwright/test";
import { inject, type ExpectedAttempt } from "@softprobe/injection/playwright";
import { lookup, refund as requestRefund } from "../src/browser";
import { order } from "../src/db";
import { assertReceipts, observe } from "../src/evidence";
import { orderView, refund as refundResult } from "../src/payloads";
import { matchesRequest } from "../src/request";
import { retrieve, refund, type Operation } from "../src/targets";
import { freshWorld } from "../src/world";

test("R01 refund deducts the fee and cancels the order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, refund },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "refund": return ctx.reply(200, refundResult(world, "SUCCESS", "100"));
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await requestRefund(page, 200);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "refund", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await response.json()).toMatchObject({
      status: "SUCCESS", bookingId: world.bookingId, refundAmount: 108,
      cancellationFee: 8, netRefundAmount: 100, currency: "USD",
    });
    await expect(page.locator("#resultModalTitle")).toHaveText("Refund Request Successful");
    await expect(page.locator("#resultModalBody")).toContainText("Net Refund: USD 100");
    expect(await order(world.bookingId)).toMatchObject({ status: "CANCELLED", payment_status: "REFUNDED" });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("R02 non-refundable fare keeps the paid order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, refund },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "refund": return ctx.reply(200, refundResult(world, "FAILED", "0"));
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await requestRefund(page, 200);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "refund", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await response.json()).toMatchObject({ status: "FAILED", failureReason: "Fare is non-refundable" });
    await expect(page.locator("#resultModalTitle")).toHaveText("Refund Request Failed");
    await expect(page.locator("#resultModalBody")).toContainText("Fare is non-refundable");
    expect(await order(world.bookingId)).toMatchObject({ status: "CONFIRMED", payment_status: "PAID" });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("R03 missing refund record keeps the paid order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, refund },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "refund": return ctx.reply(200, refundResult(world, "FAILED", "0", "Record not found"));
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await requestRefund(page, 200);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "refund", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await response.json()).toMatchObject({ status: "FAILED", failureReason: "Record not found" });
    await expect(page.locator("#resultModalTitle")).toHaveText("Refund Request Failed");
    await expect(page.locator("#resultModalBody")).toContainText("Record not found");
    expect(await order(world.bookingId)).toMatchObject({ status: "CONFIRMED", payment_status: "PAID" });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("R04 refund read timeout keeps the paid order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, refund },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "refund": return ctx.timeout("read");
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await requestRefund(page, 400);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "refund", attempt: 1, outcome: "timeout" },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await response.json()).toMatchObject({ error: "Refund processing failed" });
    await expect(page.locator("#resultModalTitle")).toHaveText("Refund Request Failed");
    expect(await order(world.bookingId)).toMatchObject({ status: "CONFIRMED", payment_status: "PAID" });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("R05 malformed refund JSON keeps the paid order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, refund },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "refund": return ctx.raw(200, "{", "application/json");
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await requestRefund(page, 400);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "refund", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await response.json()).toMatchObject({ error: "Refund processing failed" });
    await expect(page.locator("#resultModalTitle")).toHaveText("Refund Request Failed");
    expect(await order(world.bookingId)).toMatchObject({ status: "CONFIRMED", payment_status: "PAID" });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("R06 invalid refund amount keeps the paid order", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, refund },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "refund": return ctx.reply(200, refundResult(world, "SUCCESS", "not-a-number"));
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await requestRefund(page, 400);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "refund", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    expect(await response.json()).toMatchObject({ error: "Refund processing failed" });
    await expect(page.locator("#resultModalTitle")).toHaveText("Refund Request Failed");
    expect(await order(world.bookingId)).toMatchObject({ status: "CONFIRMED", payment_status: "PAID" });
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});
