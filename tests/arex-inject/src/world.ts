import { randomBytes } from "node:crypto";

export type World = {
  bookingId: string;
  confirmation: string;
  date: string;
  paymentMethod: "CREDIT_CARD" | "ALIPAY" | "WECHAT";
  bags: number;
  baggageType: "CHECKED" | "SPORTS_EQUIPMENT";
};

function tomorrow(): string {
  const date = new Date();
  date.setDate(date.getDate() + 1);
  return date.toISOString().slice(0, 10);
}

export function freshWorld(options: Partial<Pick<World, "paymentMethod" | "bags" | "baggageType">> = {}): World {
  const token = randomBytes(12).toString("hex");
  return {
    bookingId: `bk-${token}`,
    confirmation: `PNR${token.toUpperCase()}`,
    date: tomorrow(),
    paymentMethod: "CREDIT_CARD",
    bags: 1,
    baggageType: "CHECKED",
    ...options,
  };
}

export const LAST_NAME = "Chen";
export const EMAIL = "traveler@example.test";
