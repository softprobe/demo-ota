import assert from "node:assert/strict";
import { expect, test, type Page } from "@playwright/test";
import { inject, type ExpectedAttempt } from "@softprobe/injection/playwright";
import { buyBag, lookup } from "../src/browser";
import { assertReceipts, observe } from "../src/evidence";
import { baggage as baggageResult, orderView } from "../src/payloads";
import { matchesRequest } from "../src/request";
import { retrieve, services, baggage, type Operation } from "../src/targets";
import { freshWorld, type World } from "../src/world";

async function attachBaggage(page: Page, world: World, receipt: {
  baggageItems?: unknown[]; status: string; totalAmount: number;
}) {
  await test.info().attach("baggage", {
    body: JSON.stringify({
      itemCount: receipt.baggageItems?.length ?? 0,
      expectedQuantity: world.bags,
      expectedType: world.baggageType,
      status: receipt.status,
      total: receipt.totalAmount,
    }), contentType: "application/json",
  });
  const [title] = await page.locator("#resultModalTitle").allTextContents();
  const rows = await page.locator("#resultModalBody li").count();
  await test.info().attach("modal", {
    body: JSON.stringify({ title, rows }), contentType: "application/json",
  });
}

test("G01 one checked bag costs USD35", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, services, baggage },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "services": return ctx.reply(200, { IATA_ServiceListRS: { Response: { Services: [] } } });
        case "baggage": return ctx.reply(200, baggageResult(world, "SUCCESS", "35"));
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await buyBag(page, world, 200);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "services", attempt: 1, outcome: 200 },
      { operation: "baggage", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const receipt = await response.json();
    expect(receipt).toMatchObject({
      bookingId: world.bookingId, status: "SUCCESS", totalAmount: 35, currency: "USD",
    });
    await attachBaggage(page, world, receipt);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("G02 two checked bags cost USD70", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld({ bags: 2 });
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, services, baggage },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "services": return ctx.reply(200, { IATA_ServiceListRS: { Response: { Services: [] } } });
        case "baggage": return ctx.reply(200, baggageResult(world, "SUCCESS", "70"));
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await buyBag(page, world, 200);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "services", attempt: 1, outcome: 200 },
      { operation: "baggage", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const receipt = await response.json();
    expect(receipt).toMatchObject({
      bookingId: world.bookingId, status: "SUCCESS", totalAmount: 70, currency: "USD",
    });
    await attachBaggage(page, world, receipt);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("G03 golf equipment costs USD150", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld({ baggageType: "SPORTS_EQUIPMENT" });
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, services, baggage },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "services": return ctx.reply(200, { IATA_ServiceListRS: { Response: { Services: [] } } });
        case "baggage": return ctx.reply(200, baggageResult(world, "SUCCESS", "150"));
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await buyBag(page, world, 200);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "services", attempt: 1, outcome: 200 },
      { operation: "baggage", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    const receipt = await response.json();
    expect(receipt).toMatchObject({
      bookingId: world.bookingId, status: "SUCCESS", totalAmount: 150, currency: "USD",
    });
    await attachBaggage(page, world, receipt);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("G04 unsupported bag fails purchase", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, services, baggage },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "services": return ctx.reply(200, { IATA_ServiceListRS: { Response: { Services: [] } } });
        case "baggage": return ctx.reply(200, baggageResult(world, "FAILED", "0"));
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await buyBag(page, world, 200);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "services", attempt: 1, outcome: 200 },
      { operation: "baggage", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#resultModalTitle")).toHaveText("Baggage Purchase Failed");
    expect(await response.json()).toMatchObject({ status: "FAILED", failureReason: "Unsupported bag" });
    await expect(page.locator("#resultModalBody")).toContainText("Unsupported bag");
    await expect(page.locator("#resultModalBody li")).toHaveCount(0);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("G05 service list read timeout prevents purchase", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, services, baggage },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "services": return ctx.timeout("read");
        case "baggage": return ctx.fail("Unexpected purchase after service failure");
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await buyBag(page, world, 400);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "services", attempt: 1, outcome: "timeout" },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#resultModalTitle")).toHaveText("Baggage Purchase Failed");
    expect(await response.json()).toMatchObject({ error: "Baggage purchase failed" });
    await expect(page.locator("#resultModalBody li")).toHaveCount(0);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("G06 malformed service list prevents purchase", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, services, baggage },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "services": return ctx.raw(200, "{", "application/json");
        case "baggage": return ctx.fail("Unexpected purchase after service failure");
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await buyBag(page, world, 400);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "services", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#resultModalTitle")).toHaveText("Baggage Purchase Failed");
    expect(await response.json()).toMatchObject({ error: "Baggage purchase failed" });
    await expect(page.locator("#resultModalBody li")).toHaveCount(0);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("G07 purchase read timeout shows no receipt", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, services, baggage },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "services": return ctx.reply(200, { IATA_ServiceListRS: { Response: { Services: [] } } });
        case "baggage": return ctx.timeout("read");
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await buyBag(page, world, 400);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "services", attempt: 1, outcome: 200 },
      { operation: "baggage", attempt: 1, outcome: "timeout" },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#resultModalTitle")).toHaveText("Baggage Purchase Failed");
    expect(await response.json()).toMatchObject({ error: "Baggage purchase failed" });
    await expect(page.locator("#resultModalBody li")).toHaveCount(0);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("G08 malformed purchase JSON shows no receipt", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, services, baggage },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "services": return ctx.reply(200, { IATA_ServiceListRS: { Response: { Services: [] } } });
        case "baggage": return ctx.raw(200, "{", "application/json");
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await buyBag(page, world, 400);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "services", attempt: 1, outcome: 200 },
      { operation: "baggage", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#resultModalTitle")).toHaveText("Baggage Purchase Failed");
    expect(await response.json()).toMatchObject({ error: "Baggage purchase failed" });
    await expect(page.locator("#resultModalBody li")).toHaveCount(0);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});

test("G09 invalid baggage amount shows no receipt", async ({ page, context, baseURL }) => {
  assert(baseURL, "Set OTA_BASE_URL to the isolated classic test origin");
  const world = freshWorld();
  const journey = observe(page, baseURL, world);
  const run = await inject.start({
    context,
    baseURL,
    targets: { retrieve, services, baggage },
    handle(ctx) {
      if (!matchesRequest(ctx, run.sessionId, world)) return ctx.fail("Unexpected " + ctx.operation + " request");
      switch (ctx.operation) {
        case "retrieve": return ctx.reply(200, orderView(world, "CONFIRMED", "PAID"));
        case "services": return ctx.reply(200, { IATA_ServiceListRS: { Response: { Services: [] } } });
        case "baggage": return ctx.reply(200, baggageResult(world, "SUCCESS", "not-a-number"));
      }
    },
  });
  try {
    await lookup(page, world);
    const response = await buyBag(page, world, 400);
    const expected = [
      { operation: "retrieve", attempt: 1, outcome: 200 },
      { operation: "services", attempt: 1, outcome: 200 },
      { operation: "baggage", attempt: 1, outcome: 200 },
    ] satisfies ExpectedAttempt<Operation>[];
    const receipts = await run.verify(expected);
    assertReceipts(run.sessionId, receipts, expected);
    await expect(page.locator("#resultModalTitle")).toHaveText("Baggage Purchase Failed");
    expect(await response.json()).toMatchObject({ error: "Baggage purchase failed" });
    await expect(page.locator("#resultModalBody li")).toHaveCount(0);
  } finally {
    await run.stop().finally(() => journey.attach(run.sessionId, run.history()));
  }
});
