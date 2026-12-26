import { expect, type Locator, type Page } from "@playwright/test";
import { EMAIL, LAST_NAME, type World } from "./world";

// Subscribe before clicking. An alert stalls the page until it is dismissed.
async function submit(page: Page, button: Locator, path: string, status: number, alert?: string) {
  const entry = new URL("/api/flights/" + path, page.url()).href;
  const [response, message] = await Promise.all([
    page.waitForResponse(r => r.url() === entry && r.request().method() === "POST"),
    alert ? page.waitForEvent("dialog").then(async dialog => {
      await dialog.dismiss();
      return dialog.message();
    }) : undefined,
    button.click(),
  ]);
  expect(response.status()).toBe(status);
  if (alert) expect(message).toBe(alert);
  return response;
}

export async function search(page: Page, world: World, status = 200) {
  await page.goto("/");
  await page.selectOption("#fromCity", "LHR");
  await page.selectOption("#toCity", "CDG");
  await page.fill("#departureDate", world.date);
  return submit(page, page.locator("#searchForm button[type=submit]"), "search", status,
    status === 400 ? "Search failed, please try again" : undefined);
}

export async function openDetail(page: Page) {
  await page.waitForURL("**/list.html");
  await page.locator("#flightList .btn-select").first().click();
  await page.waitForURL("**/detail.html");
}

export async function book(page: Page, world: World, status = 200) {
  await search(page, world);
  await openDetail(page);
  await page.locator("#flightOptions .btn-book").first().click();
  await page.waitForURL("**/booking.html");
  await page.fill("input[name='passenger_1_lastName']", LAST_NAME);
  await page.fill("input[name='passenger_1_firstName']", "Alex");
  await page.selectOption("select[name='passenger_1_documentType']", "PASSPORT");
  await page.fill("input[name='passenger_1_documentNumber']", "TEST123");
  await page.fill("#contactPhone", "15555550100");
  await page.fill("#contactEmail", EMAIL);
  const response = await submit(page, page.locator("#bookingForm button[type=submit]"), "book", status,
    status === 400 ? "Booking failed, please try again" : undefined);
  if (status === 200) {
    await page.waitForURL("**/payment.html");
    await expect(page.locator("#flightInfo")).toContainText("PNR: " + world.confirmation);
    await expect(page.locator("#priceSummary .text-end.h5")).toHaveText("USD108");
  } else {
    await expect(page).toHaveURL(/\/booking\.html$/);
  }
  return response;
}

export async function pay(page: Page, world: World, result: "success" | "failed" | "error") {
  await page.locator(`.payment-method[onclick*="${world.paymentMethod}"]`).click();
  if (world.paymentMethod === "CREDIT_CARD") {
    await page.fill("#cardHolderName", "Alex Chen");
    await page.fill("#cardNumber", "4242424242424242");
    await page.fill("#cardExpiry", "12/30");
    await page.fill("#cardCvv", "123");
  }
  const alert = result === "error" ? "Payment failed with status 400."
    : result === "failed" ? "Payment completed but with unexpected status. Please contact support." : undefined;
  const button = page.locator(".btn-pay");
  const response = await submit(page, button, "payandissue", result === "error" ? 400 : 200, alert);
  if (result === "success") {
    await expect(page.locator("#successArea")).toBeVisible();
    await expect(page.locator("#ticketDetails")).toContainText("tx-" + world.bookingId);
    await expect(page.locator("#ticketDetails")).toContainText(world.confirmation);
  } else {
    await expect(button).toBeEnabled();
    await expect(page.locator("#successArea")).toBeHidden();
    if (result === "failed") expect(await response.json()).toMatchObject({ status: "FAILED" });
    else expect(await response.text()).toBe("");
  }
}

export async function lookup(page: Page, world: World, status = 200) {
  await page.goto("/orders.html");
  await page.fill("#confirmationNumber", world.confirmation);
  await page.fill("#passengerLastName", world.effect === "surname" ? "Wrong" : LAST_NAME);
  const response = await submit(page, page.locator("#searchOrderForm button[type=submit]"), "orders/query", status);
  if (status === 200) {
    await expect(page.locator("#orderConfirmation")).toHaveText(world.confirmation);
    await expect(page.locator("#passengerInfo")).toContainText("Alex Chen");
  }
  return response;
}

export async function refund(page: Page, status: number) {
  await page.getByRole("button", { name: "Request Refund" }).click();
  await page.selectOption("#refundReason", "PERSONAL_REASON");
  return submit(page, page.getByRole("button", { name: "Confirm Refund" }), "refund/process", status);
}

export async function buyBag(page: Page, world: World, status: number) {
  await page.locator("#actionButtons .btn-baggage").click();
  await page.selectOption("#baggagePassenger", "pax-1");
  await page.locator(`.baggage-option[data-type="${world.baggageType}"]`).click();
  if (world.baggageType === "SPORTS_EQUIPMENT") await page.selectOption("#equipmentType", "GOLF");
  await page.fill("#baggageQuantity", String(world.bags));
  const purchase = page.locator("#baggageModal").getByRole("button", { name: "Purchase Baggage" });
  return submit(page, purchase, "baggage/purchase", status);
}
