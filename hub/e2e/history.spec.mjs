import { expect, test } from "@playwright/test";

import { startHub } from "./hub-fixture.mjs";

const SEEDED = 230;   // more than two pages, so paging has to repeat

let hub;
test.beforeAll(async () => { hub = await startHub({ history: SEEDED }); });
test.afterAll(async () => { await hub.stop(); });

test.beforeEach(async ({ page }) => {
  await page.goto(hub.baseURL + "#history");
  await expect(page.getByRole("heading", { name: "History" })).toBeVisible();
});

const rows = (page) => page.locator(".card").filter({ hasText: "Seeded line" });

test("shows the first page and offers the rest", async ({ page }) => {
  await expect(rows(page)).toHaveCount(100);
  await expect(page.getByRole("button", { name: "Load 130 more" })).toBeVisible();
  // Newest first: the last seeded row is on top, the oldest is not loaded yet.
  await expect(page.getByText(`"Seeded line ${SEEDED - 1}"`)).toBeVisible();
  await expect(page.getByText('"Seeded line 0"')).toHaveCount(0);
});

test("load more walks to the oldest row without duplicating any", async ({ page }) => {
  await page.getByRole("button", { name: "Load 130 more" }).click();
  await expect(rows(page)).toHaveCount(200);
  await expect(page.getByRole("button", { name: "Load 30 more" })).toBeVisible();

  await page.getByRole("button", { name: "Load 30 more" }).click();
  await expect(rows(page)).toHaveCount(SEEDED);
  await expect(page.getByRole("button", { name: /Load \d+ more/ })).toHaveCount(0);
  await expect(page.getByText('"Seeded line 0"')).toBeVisible();

  const ids = await page.locator(".card [download]").evaluateAll(
    links => links.map(a => a.getAttribute("download")));
  expect(new Set(ids).size).toBe(SEEDED);
});

test("deleting a loaded row updates the remaining count", async ({ page }) => {
  await expect(page.getByRole("button", { name: "Load 130 more" })).toBeVisible();
  await rows(page).first().getByTitle("Delete").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();

  await expect(rows(page)).toHaveCount(99);
  await expect(page.getByRole("button", { name: "Load 130 more" })).toBeVisible();
  await expect(page.getByText(`"Seeded line ${SEEDED - 1}"`)).toHaveCount(0);
});
