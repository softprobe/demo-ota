import type { BrowserContext } from "@playwright/test";

export type Json = null | boolean | number | string | Json[] | { [key: string]: Json };

export type Operation =
  | "search"
  | "price"
  | "create"
  | "booked"
  | "authorize"
  | "issue"
  | "ticketed"
  | "retrieve"
  | "refund"
  | "reshop"
  | "change"
  | "services"
  | "baggage";

export type Target = {
  entry: string;
  service: "airline" | "payment" | "notification";
  path: string;
};

export type Decision =
  | { kind: "json"; status: number; body: Json }
  | { kind: "raw"; status: number; body: string; mediaType: string }
  | { kind: "timeout"; phase: "read" }
  | { kind: "fail"; reason: string };

export type Call = {
  id: string;
  spanId: string;
  client: string;
  method: string;
  url: string;
  headers: Record<string, string>;
  json: unknown;
};

export type Context = {
  sessionId: string;
  traceId: string;
  entry: { service: string; method: string; path: string; query: Record<string, string>; headers: Record<string, string> };
  operation: Operation;
  call: Call;
  attempt: number;
  sample(name: string): Json;
  reply(status: number, json: Json): Decision;
  raw(status: number, text: string, mediaType: string): Decision;
  timeout(phase: "read"): Decision;
  fail(reason: string): Decision;
};

export type ExpectedAttempt = {
  operation: Operation;
  outcome: number | "timeout";
  attempt?: number;
};

export type Delivery = {
  sessionId: string;
  traceId: string;
  callId: string;
  operation: Operation;
  attempt: number;
  outcome: number | "timeout" | "blocked";
};

export type Run = {
  sessionId: string;
  post(path: string, json: Json): Promise<{ status: number; json: unknown }>;
  verify(expected: ExpectedAttempt[]): Promise<Delivery[]>;
  history(): Delivery[];
  stop(): Promise<void>;
};

export declare const inject: {
  inspect(input: { baseURL: string }): Promise<{ operations: Operation[] }>;
  start(input: {
    context: BrowserContext;
    baseURL: string;
    targets: Partial<Record<Operation, Target>>;
    samples?: Record<string, Json>;
    handle(ctx: Context): Decision;
  }): Promise<Run>;
};
