import { expect, test as base, type Page } from "@playwright/test";
import { inject, type Delivery, type Run } from "@softprobe/inject/playwright";
import { ALL_TARGETS, handle, type Operation } from "./handle";
import { shopping } from "./payloads";
import type { World } from "./world";

const FLOW = {
  search: ["search"],
  book: ["search", "price", "create", "booked"],
  pay: ["search", "price", "create", "booked", "authorize", "issue", "ticketed"],
  lookup: ["retrieve"],
  refund: ["retrieve", "refund"],
  change: ["retrieve", "reshop", "change"],
  baggage: ["retrieve", "services", "baggage"],
} as const satisfies Record<string, readonly Operation[]>;

type Session = Run<Operation>;
type Start = (world: World, flow: keyof typeof FLOW, page?: Page) => Promise<Session>;

// Playwright reports teardown errors alongside any failed UI or database assertion.
export const test = base.extend<{ start: Start }>({
  start: async ({ page, baseURL }, use, info) => {
    if (!baseURL) throw new Error("Set OTA_BASE_URL to the isolated classic test origin");
    const sessions: Session[] = [];
    await use(async (world, flow, target = page) => {
      const operations = FLOW[flow];
      const targets = Object.fromEntries(operations.map(name => [name, ALL_TARGETS[name]]));
      let owner: string | undefined;
      const run = await inject.start<Operation>({
        context: target.context(),
        baseURL,
        targets,
        samples: world.effect === "sample" ? { pinnedOffer: shopping(world) } : undefined,
        handle(ctx) {
          if (!owner || ctx.sessionId !== owner) return ctx.fail("Foreign or inactive test session");
          return handle(world, ctx);
        },
      });
      owner = run.sessionId;
      sessions.push(run);
      expect(owner).toMatch(/^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i);
      return run;
    });
    const results = await Promise.allSettled(sessions.map(async (run, index) => {
      try {
        await info.attach(`delivery-${index}`, {
          body: JSON.stringify(run.history()), contentType: "application/json",
        });
      } finally {
        await run.stop();
      }
    }));
    const errors = results.filter(result => result.status === "rejected");
    if (errors.length) throw new AggregateError(errors.map(error => error.reason), "Injection teardown failed");
  },
});

type Expected = [Operation, number | "timeout"];

// Within a classic journey only the calls belonging to one entry share a trace.
// A second click on the same button starts a fresh trace with the next attempt.
export async function verify(run: Session, expected: Expected[]): Promise<Delivery<Operation>[]> {
  const counts = new Map<Operation, number>();
  const sequence = expected.map(([operation, outcome]) => {
    const attempt = (counts.get(operation) ?? 0) + 1;
    counts.set(operation, attempt);
    return { operation, outcome, attempt };
  });
  const receipts = await run.verify(sequence);
  expect(receipts).toHaveLength(sequence.length);
  expect(new Set(receipts.map(item => item.callId)).size).toBe(receipts.length);
  const traces = new Set<string>();
  for (const [index, item] of receipts.entries()) {
    expect(item).toMatchObject({ ...sequence[index], sessionId: run.sessionId });
    expect(item.traceId).toMatch(/^(?!0{32}$)[0-9a-f]{32}$/);
    expect(item.selectedDigest).toBeTruthy();
    expect(item.deliveredDigest).toBe(item.selectedDigest);
    const entry = ALL_TARGETS[item.operation].entry;
    const previous = receipts[index - 1];
    const sameEntry = previous && ALL_TARGETS[previous.operation].entry === entry
      && previous.operation !== item.operation;
    if (sameEntry) expect(item.traceId).toBe(previous.traceId);
    else expect(traces.has(item.traceId)).toBe(false);
    traces.add(item.traceId);
  }
  return receipts;
}
