import { expect, test } from "@playwright/test";
import { expectSearchAlert, openDetail, search } from "../src/browser";
import { outcomeFor } from "../src/handle";
import { expectOps, start } from "../src/run";
import { freshWorld, type Effect } from "../src/world";

const failures: Array<[string, Effect]> = [
  ["S06", 401], ["S07", 403], ["S08", 429], ["S09", 503], ["S10", "timeout"],
  ["S11", "badJson"], ["S12", "missing"], ["S13", "soldOut"],
];

test("S01 normal search shows DA100 and USD108", async ({ page }) => {
  const world = freshWorld("search", "normal");
  const run = await start(page, world, "search");
  try {
    await search(page);
    await expect(page.getByText("DA100")).toBeVisible();
    await openDetail(page);
    await expect(page.getByText("USD108")).toBeVisible();
    await run.verify(expectOps([["search", 200]]));
  } finally {
    await run.stop();
  }
});

test("S02 two flights show distinct numbers", async ({ page }) => {
  const world = freshWorld("search", "twoFlights");
  const run = await start(page, world, "search");
  try {
    await search(page);
    await expect(page.getByText("DA100")).toBeVisible();
    await expect(page.getByText("DA200")).toBeVisible();
    await run.verify(expectOps([["search", 200]]));
  } finally {
    await run.stop();
  }
});

test("S03 two fares show Standard and Flex", async ({ page }) => {
  const world = freshWorld("search", "twoFares");
  const run = await start(page, world, "search");
  try {
    await search(page);
    await openDetail(page);
    await expect(page.getByText("Standard")).toBeVisible();
    await expect(page.getByText("Flex")).toBeVisible();
    await run.verify(expectOps([["search", 200]]));
  } finally {
    await run.stop();
  }
});

test("S04 calendar shows the selected departure date", async ({ page }) => {
  const world = freshWorld("search", "calendar");
  const run = await start(page, world, "search");
  try {
    await search(page);
    await expect(page.locator("#dateNavigation")).toContainText(world.date);
    await run.verify(expectOps([["search", 200]]));
  } finally {
    await run.stop();
  }
});

test("S05 empty inventory renders zero flights", async ({ page }) => {
  const world = freshWorld("search", "empty");
  const run = await start(page, world, "search");
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  try {
    await search(page);
    await page.waitForURL("**/list.html");
    await expect(page.locator("#resultCount")).toHaveText("0 results");
    expect(errors).toEqual([]);
    await run.verify(expectOps([["search", 200]]));
  } finally {
    await run.stop();
  }
});

for (const [id, effect] of failures) {
  test(`${id} search failure stays on the form`, async ({ page }) => {
    const world = freshWorld("search", effect);
    const run = await start(page, world, "search");
    try {
      const dialog = page.waitForEvent("dialog");
      await search(page);
      expect((await dialog).message()).toContain("Search failed");
      await expect(page).toHaveURL(/\/$|index\.html/);
      await run.verify(expectOps([["search", outcomeFor(effect)]]));
    } finally {
      await run.stop();
    }
  });
}

test("S14 retry succeeds on a second search", async ({ page }) => {
  const world = freshWorld("search", "retry");
  const run = await start(page, world, "search");
  try {
    const dialog = page.waitForEvent("dialog");
    await search(page);
    await dialog;
    await search(page);
    await expect(page.getByText("DA100")).toBeVisible();
    const history = run.history();
    expect(history.map((item) => item.traceId).filter((id, index, all) => all.indexOf(id) === index)).toHaveLength(2);
    await run.verify([
      { operation: "search", outcome: 503, attempt: 1 },
      { operation: "search", outcome: 200, attempt: 2 },
    ]);
  } finally {
    await run.stop();
  }
});

test("S15 edited sample fare becomes USD162 after tax", async ({ page }) => {
  const world = freshWorld("search", "sample");
  const run = await start(page, world, "search");
  try {
    await search(page);
    await openDetail(page);
    await expect(page.getByText("USD162")).toBeVisible();
    await run.verify(expectOps([["search", 200]]));
  } finally {
    await run.stop();
  }
});
