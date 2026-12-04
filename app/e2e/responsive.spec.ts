import { expect, test } from "@playwright/test";

const PAGES = [
  "/",
  "/studio?t=launchGuard&kEarly=100&tMin=15&kLate=5000",
  "/simulate?t=launchGuard&kEarly=100&tMin=15&kLate=5000",
  "/inspect",
  "/publish?t=sizeCap&k=1000",
  "/explorer",
];

/** Runs in both projects (desktop 1280px and Pixel 7). The page body must never scroll horizontally. */
for (const path of PAGES) {
  test(`no horizontal page overflow: ${path}`, async ({ page }) => {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(overflow).toBeLessThanOrEqual(1);
    await expect(page.locator("h1").first()).toBeVisible();
  });
}

test("mobile menu exposes all primary routes", async ({ page, isMobile }) => {
  test.skip(!isMobile, "mobile only");
  await page.goto("/");
  await page.getByRole("button", { name: "Menu" }).click();
  const nav = page.getByRole("navigation", { name: "Primary mobile" });
  for (const n of ["Policy Studio", "Simulator", "Circuit Inspector", "Publish & Bind", "Pools"]) await expect(nav.getByRole("link", { name: n })).toBeVisible();
});
