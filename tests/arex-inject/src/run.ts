import { inject, type ExpectedAttempt, type Operation, type Run } from "@softprobe/inject/playwright";
import type { Page } from "@playwright/test";
import { ALL_TARGETS, handle } from "./handle";
import { shopping } from "./payloads";
import { BASE_URL, type World } from "./world";

const FLOW: Record<string, Operation[]> = {
  search: ["search"],
  book: ["search", "price", "create", "booked"],
  pay: ["search", "price", "create", "booked", "authorize", "issue", "ticketed"],
  lookup: ["retrieve"],
  refund: ["retrieve", "refund"],
  change: ["retrieve", "reshop", "change"],
  baggage: ["retrieve", "services", "baggage"],
};

export async function start(page: Page, world: World, flow: keyof typeof FLOW): Promise<Run> {
  const names = FLOW[flow];
  const targets = Object.fromEntries(names.map((name) => [name, ALL_TARGETS[name]]));
  return inject.start({
    context: page.context(),
    baseURL: BASE_URL,
    targets,
    samples: { pinnedOffer: shopping({ ...world, effect: "sample" }, "150") },
    handle: (ctx) => handle(world, ctx),
  });
}

export function expectOps(operations: Array<[Operation, number | "timeout"]>): ExpectedAttempt[] {
  return operations.map(([operation, outcome]) => ({ operation, outcome }));
}
