import { randomBytes } from "node:crypto";

export type Effect =
  | "normal"
  | "twoFlights"
  | "twoFares"
  | "calendar"
  | "empty"
  | "timeout"
  | "badJson"
  | "missing"
  | "nullJson"
  | "soldOut"
  | "retry"
  | "sample"
  | "expired"
  | "invalidAmount"
  | "undelivered"
  | "declined"
  | "blankId"
  | "missingId"
  | "alipay"
  | "wechat"
  | "cancelled"
  | "changed"
  | "pending"
  | "notFound"
  | "surname"
  | "denied"
  | "changeLink"
  | "noCities"
  | "double"
  | "sports"
  | 401
  | 402
  | 403
  | 404
  | 429
  | 500
  | 503
  | 504;

export type World = {
  bookingId: string;
  confirmation: string;
  date: string;
  target: string;
  effect: Effect;
  paymentMethod: "CREDIT_CARD" | "ALIPAY" | "WECHAT";
  bags: number;
  baggageType: "CHECKED" | "SPORTS_EQUIPMENT";
};

export function tomorrow(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function freshWorld(target: string, effect: Effect): World {
  const token = randomBytes(4).toString("hex");
  return {
    bookingId: `bk-${token}`,
    confirmation: `PNR${token.slice(0, 4).toUpperCase()}`,
    date: tomorrow(),
    target,
    effect,
    paymentMethod: effect === "alipay" ? "ALIPAY" : effect === "wechat" ? "WECHAT" : "CREDIT_CARD",
    bags: effect === "double" ? 2 : 1,
    baggageType: effect === "sports" ? "SPORTS_EQUIPMENT" : "CHECKED",
  };
}

export const BASE_URL = process.env.OTA_BASE_URL ?? "http://127.0.0.1:8080";
export const TAXED = "108";
export const LAST_NAME = "Chen";
export const EMAIL = "traveler@example.test";
