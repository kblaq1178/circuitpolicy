import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { connectLocal, forkAvailable, resetFork } from "./helpers";

/**
 * Pool Explorer in isolation, against the seeded LOCAL fixture pool (script/SeedFixture.s.sol): no publishing
 * workflow. Real contracts, nothing mocked. Instrumented: page errors and failed RPC requests are logged, and
 * the fork is reset to the clean baseline first, so the test is re-runnable.
 */
const fixtureFile = path.resolve(__dirname, "../../deployments/fixture.json");

test.describe("Pool Explorer (local fork fixture)", () => {
  let poolId = "";
  let tMin = 0;
  let gates = 0;
  test.beforeAll(async () => {
    test.skip(!(await forkAvailable()), "local fork not running (scripts\\local-fork.ps1)");
    test.skip(!fs.existsSync(fixtureFile), "fixture not seeded (script/SeedFixture.s.sol)");
    const fx = JSON.parse(fs.readFileSync(fixtureFile, "utf8"));
    poolId = fx.poolId;
    tMin = fx.tMin;
    gates = fx.gates;
    await resetFork();
  });

  test("loads the bound policy and enforces it", async ({ page }) => {
    page.on("pageerror", (e) => console.log("[pageerror]", e.message));
    page.on("requestfailed", (r) => console.log("[requestfailed]", r.url(), r.failure()?.errorText));
    const t0 = Date.now();
    const mark = (s: string) => console.log(`[${((Date.now() - t0) / 1000).toFixed(1)}s] ${s}`);

    await page.goto(`/explorer?pool=${poolId}`);
    await expect(page.getByTestId("pool-policy")).toContainText("Launch Guard", { timeout: 30_000 });
    await expect(page.getByTestId("pool-policy")).toContainText("byte-identical");
    mark("pool page loaded");

    await connectLocal(page);
    await page.getByTestId("enf-amount").fill("50");
    await page.getByTestId("enf-swap").click();
    await expect(page.getByTestId("enf-result")).toHaveAttribute("data-allow", "true", { timeout: 30_000 });
    await expect(page.getByTestId("enf-result")).toContainText("Swap executed");
    mark("50 LAUNCH executed");

    await page.getByTestId("enf-amount").fill("500");
    await page.getByTestId("enf-swap").click();
    await expect(page.getByTestId("enf-result")).toHaveAttribute("data-allow", "false", { timeout: 30_000 });
    await expect(page.getByTestId("enf-result")).toContainText("SwapRejectedByPolicy");
    mark("500 LAUNCH rejected (not broadcast)");

    // The fixture pool's age is unknown (fork time keeps running), so read the minute before and after.
    // the page formats with toLocaleString ("10,082"): strip separators before parsing
    const minuteNow = async () => Number((await page.getByText(/Expected at minute [\d,]+/).innerText()).match(/minute ([\d,]+)/)![1].replace(/,/g, ""));
    const before = await minuteNow();
    await page.getByLabel("Minutes to advance").fill(String(tMin + 1));
    await page.getByTestId("enf-warp").click();
    await expect.poll(minuteNow, { timeout: 30_000 }).toBeGreaterThanOrEqual(before + tMin + 1);
    expect(await minuteNow()).toBeGreaterThan(tMin); // past the launch window
    await page.getByTestId("enf-amount").fill("500");
    await page.getByTestId("enf-swap").click();
    await expect(page.getByTestId("enf-result")).toHaveAttribute("data-allow", "true", { timeout: 30_000 });
    await page.getByTestId("enf-amount").fill("6000");
    await page.getByTestId("enf-check").click();
    await expect(page.getByTestId("enf-result")).toHaveAttribute("data-allow", "false", { timeout: 30_000 });
    mark(`after the ${tMin}-minute window: 500 executed, 6000 rejected`);

    await page.getByRole("link", { name: "Inspect circuit" }).click();
    await expect(page.getByTestId("insp-gates")).toHaveText(String(gates), { timeout: 30_000 });
    await expect(page.getByTestId("netlist-match")).toHaveAttribute("data-ok", "true");
    mark("inspector: on-chain netlist byte-identical");

    await page.getByRole("link", { name: "Pools" }).first().click();
    await expect(page.getByTestId("pool-table")).toContainText(poolId.slice(0, 10), { timeout: 30_000 });
    mark("pool list shows the fixture");
  });
});
