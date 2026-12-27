import { expect, test, type Page } from "@playwright/test";
import type { Delivery, ExpectedAttempt } from "@softprobe/injection/playwright";
import { order, payments } from "./db";
import { ALL_TARGETS, type Operation } from "./targets";
import type { World } from "./world";

export function assertReceipts(owner: string, receipts: Delivery<Operation>[], expected: ExpectedAttempt<Operation>[]) {
  expect(owner).toMatch(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
  expect(receipts).toHaveLength(expected.length);
  expect(new Set(receipts.map(item => item.callId)).size).toBe(receipts.length);
  const traces = new Set<string>();
  const replays = new Set<string>();
  for (const [index, item] of receipts.entries()) {
    expect(item).toMatchObject({ ...expected[index], sessionId: owner });
    expect(item.traceId).toMatch(/^(?!0{32}$)[0-9a-f]{32}$/);
    expect(item.replayId).toMatch(/^(?!0{32}$)[0-9a-f]{32}$/);
    expect(item.replayId).not.toBe(item.traceId);
    expect(item.selectedDigest).toBeTruthy();
    expect(item.deliveredDigest).toBe(item.selectedDigest);
    const previous = receipts[index - 1];
    const sameEntry = previous && ALL_TARGETS[previous.operation].entry === ALL_TARGETS[item.operation].entry
      && previous.operation !== item.operation;
    if (sameEntry) {
      expect(item.traceId).toBe(previous.traceId);
      expect(item.replayId).toBe(previous.replayId);
    } else {
      expect(traces.has(item.traceId)).toBe(false);
      expect(replays.has(item.replayId)).toBe(false);
    }
    replays.add(item.replayId);
    traces.add(item.traceId);
  }
}

export function observe(page: Page, baseURL: string, world: World) {
  const entries: { action: string; path: string; status: number }[] = [];
  const scriptErrors: string[] = [];
  const peers: { owner: string; receipts: Delivery<Operation>[] }[] = [];
  const presentation: { resultCount?: string[]; alerts?: string[]; orderVisible?: boolean } = {};

  function watch(target: Page) {
    target.on("pageerror", error => scriptErrors.push(error.message));
    target.on("response", response => {
      const { origin, pathname } = new URL(response.url());
      if (origin === baseURL && pathname.startsWith("/api/flights/") && response.request().method() === "POST") {
        entries.push({ action: "browser", path: pathname, status: response.status() });
      }
    });
  }

  watch(page);
  async function attach(owner: string, receipts: Delivery<Operation>[]) {
    for (const [index, session] of [{ owner, receipts }, ...peers].entries()) {
      await test.info().attach(`delivery-${index}`, {
        body: JSON.stringify(session), contentType: "application/json",
      });
    }
    const row = await order(world.bookingId);
    const charges = await payments(world.bookingId);
    const database = {
      order: row && { status: row.status, payment: row.payment_status, flight: row.flight_id, fare: row.fare_id },
      payments: charges.map(({ status, amount, currency, payment_method }) => ({ status, amount, currency, payment_method })),
    };
    await test.info().attach("journey", {
      body: JSON.stringify({ entries, database, scriptErrors, presentation }), contentType: "application/json",
    });
  }
  return { attach, watch, entries, presentation, peers };
}
