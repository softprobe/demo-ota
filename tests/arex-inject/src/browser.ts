import type { Page } from "@playwright/test";
import { EMAIL, LAST_NAME, type World } from "./world";

export async function search(page: Page): Promise<void> {
  await page.goto("/");
  await page.selectOption("#fromCity", "LHR");
  await page.selectOption("#toCity", "CDG");
  await page.locator("#searchForm button[type=submit]").click();
}

export async function expectSearchAlert(page: Page): Promise<void> {
  page.once("dialog", (dialog) => dialog.accept());
  await page.waitForURL((url) => url.pathname === "/" || url.pathname.endsWith("/index.html") || url.pathname === "");
}

export async function openDetail(page: Page): Promise<void> {
  await page.waitForURL("**/list.html");
  await page.getByRole("button", { name: "Select →" }).first().click();
  await page.waitForURL("**/detail.html");
}

export async function book(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Book" }).first().click();
  await page.waitForURL("**/booking.html");
  await page.fill("input[name='passenger_1_lastName']", LAST_NAME);
  await page.fill("input[name='passenger_1_firstName']", "Alex");
  await page.selectOption("select[name='passenger_1_documentType']", "PASSPORT");
  await page.fill("input[name='passenger_1_documentNumber']", "TEST123");
  await page.fill("#contactPhone", "15555550100");
  await page.fill("#contactEmail", EMAIL);
  await page.click("#bookingForm button[type=submit]");
}

export async function pay(page: Page, world: World): Promise<void> {
  await page.waitForURL("**/payment.html");
  const label = world.paymentMethod === "ALIPAY" ? "Alipay" : world.paymentMethod === "WECHAT" ? "WeChat Pay" : "Credit Card";
  await page.locator(".payment-method", { hasText: label }).first().click();
  if (world.paymentMethod === "CREDIT_CARD") {
    await page.fill("#cardHolderName", "Alex Chen");
    await page.fill("#cardNumber", "4242424242424242");
    await page.fill("#cardExpiry", "12/30");
    await page.fill("#cardCvv", "123");
  }
  await page.getByRole("button", { name: "Pay Now" }).click();
}

export async function lookup(page: Page, world: World, lastName = LAST_NAME): Promise<void> {
  await page.goto("/orders.html");
  await page.fill("#confirmationNumber", world.confirmation);
  await page.fill("#passengerLastName", lastName);
  await page.click("#searchOrderForm button[type=submit]");
}

export async function refund(page: Page): Promise<void> {
  await page.getByRole("button", { name: "Request Refund" }).click();
  await page.selectOption("#refundReason", "PERSONAL_REASON");
  await page.getByRole("button", { name: "Confirm Refund" }).click();
}

export async function buyBag(page: Page, world: World): Promise<void> {
  await page.getByRole("button", { name: "Purchase Baggage" }).click();
  await page.selectOption("#baggagePassenger", "pax-1");
  await page.locator(`.baggage-option[data-type="${world.baggageType}"]`).click();
  if (world.baggageType === "SPORTS_EQUIPMENT") await page.selectOption("#equipmentType", "GOLF");
  await page.fill("#baggageQuantity", String(world.bags));
  await page.getByRole("button", { name: "Purchase Baggage" }).last().click();
}
