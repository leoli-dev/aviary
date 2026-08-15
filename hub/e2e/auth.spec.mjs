import { expect, test } from "@playwright/test";

import { startHub } from "./hub-fixture.mjs";

const TOKEN = "e2e-secret-token";

test.describe("a hub with no access token", () => {
  let hub;
  test.beforeAll(async () => { hub = await startHub(); });
  test.afterAll(async () => { await hub.stop(); });

  test("loads straight into the WebUI", async ({ page }) => {
    const problems = [];
    page.on("console", msg => { if (msg.type() === "error") problems.push(msg.text()); });
    page.on("pageerror", err => problems.push(String(err)));

    await page.goto(hub.baseURL);
    await expect(page.getByRole("heading", { name: "Engines" })).toBeVisible();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // The engine list arrives over SSE, proving the stream connected.
    await expect(page.getByText("Fake (test tones)")).toBeVisible();

    // Every page shares the module graph, so visiting them all catches a
    // broken import or a missing translation key.
    for (const tab of ["Studio", "Voices", "History", "Settings"]) {
      await page.getByRole("button", { name: tab }).first().click();
      await expect(page.getByRole("heading", { name: tab })).toBeVisible();
    }
    expect(problems).toEqual([]);
  });
});

test.describe("a hub guarded by an access token", () => {
  let hub;
  test.beforeAll(async () => { hub = await startHub({ hub: { auth_token: TOKEN } }); });
  test.afterAll(async () => { await hub.stop(); });

  test("serves the shell but gates the API until the token is entered", async ({ page }) => {
    await page.goto(hub.baseURL);
    const gate = page.getByRole("dialog");
    await expect(gate).toBeVisible();
    await expect(gate.getByText("Access token required")).toBeVisible();
    // Nothing from the API rendered behind the gate.
    await expect(page.getByText("Fake (test tones)")).toHaveCount(0);

    await page.getByPlaceholder("Access token").fill(TOKEN);
    await page.getByRole("button", { name: "Unlock" }).click();

    await expect(gate).toHaveCount(0);
    await expect(page.getByText("Fake (test tones)")).toBeVisible();
  });

  test("keeps the token across reloads", async ({ page }) => {
    await page.goto(hub.baseURL);
    await page.getByPlaceholder("Access token").fill(TOKEN);
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByText("Fake (test tones)")).toBeVisible();

    await page.reload();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(page.getByText("Fake (test tones)")).toBeVisible();
  });

  test("re-prompts when the stored token is wrong", async ({ page }) => {
    await page.goto(hub.baseURL);
    await page.evaluate(() => localStorage.setItem("aviary-token", "stale"));
    await page.reload();

    await expect(page.getByRole("dialog")).toBeVisible();
    await page.getByPlaceholder("Access token").fill(TOKEN);
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByText("Fake (test tones)")).toBeVisible();
  });

  test("authorises audio and log streams that cannot send a header", async ({ page }) => {
    await page.goto(hub.baseURL);
    await page.getByPlaceholder("Access token").fill(TOKEN);
    await page.getByRole("button", { name: "Unlock" }).click();
    await expect(page.getByText("Fake (test tones)")).toBeVisible();

    const status = await page.evaluate(async () => {
      const url = new URL("/api/engines", location.origin);
      url.searchParams.set("token", localStorage.getItem("aviary-token"));
      return (await fetch(url)).status;
    });
    expect(status).toBe(200);
  });
});
