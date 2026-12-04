import { expect, test } from "@playwright/test";
import { connectLocal, forkAvailable, resetFork, runStep } from "./helpers";

/**
 * The demo workflow, end to end, against the LOCAL anvil fork of X Layer with REAL contracts:
 * real TapeOut factory/processor, real Uniswap v4 PoolManager, our hook. Nothing is mocked.
 *   Configure → Compile → Verify → Publish → Bind → Enforce → Inspect
 * The fork is reset to the clean baseline (scripts\local-fork.ps1) BEFORE the test, so it can be re-run even
 * after an interrupted run.
 */
const POLICY = "t=launchGuard&kEarly=100&tMin=15&kLate=5000&s0=LAUNCH&d0=18&u0=1&s1=dUSD&d1=6&u1=0.05";

test.describe("Launch Guard demo workflow (local fork)", () => {
  test.beforeAll(async () => {
    test.skip(!(await forkAvailable()), "local fork not running (scripts\\local-fork.ps1)");
    await resetFork();
  });

  test("configure, publish, bind, enforce, inspect", async ({ page }) => {
    // Configure + Compile
    await page.goto(`/studio?${POLICY}`);
    await expect(page.getByTestId("policy-description")).toContainText("first 15 minutes");
    await expect(page.getByTestId("policy-description")).toContainText("100 LAUNCH / 5 dUSD");
    await expect(page.getByTestId("gate-count")).toHaveText("141 NAND");

    // Publish (client-side navigation keeps the wallet session)
    await page.getByTestId("to-publish").click();
    await connectLocal(page);
    await runStep(page, "step-approve-factory");
    await runStep(page, "step-create-cpu");
    await expect(page.getByText(/recognised by the TapeOut factory/i)).toBeVisible({ timeout: 120_000 });
    await runStep(page, "step-approve-gates");
    await runStep(page, "step-mint");
    await runStep(page, "step-tapeout");
    // Verify publication: on-chain netlist == compiled
    await expect(page.getByText(/is byte-identical to the compiled policy \(141 gates/)).toBeVisible();

    // Bind + create pool in one transaction, then verify the stored binding
    await runStep(page, "step-bind");
    await expect(page.getByTestId("binding-result")).toContainText("Binding verified");
    await runStep(page, "step-liquidity");

    // Enforce
    await page.getByTestId("open-pool").click();
    await expect(page.getByTestId("pool-policy")).toContainText("Launch Guard", { timeout: 120_000 });
    await expect(page.getByTestId("pool-policy")).toContainText("byte-identical");

    // 50 LAUNCH at minute 0: allowed (≤ 100 units)
    await page.getByTestId("enf-amount").fill("50");
    await page.getByTestId("enf-swap").click();
    await expect(page.getByTestId("enf-result")).toHaveAttribute("data-allow", "true", { timeout: 120_000 });
    await expect(page.getByTestId("enf-result")).toContainText("Swap executed");

    // 500 LAUNCH at minute 0: rejected by the circuit, with the policy error decoded
    await page.getByTestId("enf-amount").fill("500");
    await page.getByTestId("enf-swap").click();
    await expect(page.getByTestId("enf-result")).toHaveAttribute("data-allow", "false", { timeout: 120_000 });
    await expect(page.getByTestId("enf-result")).toContainText("SwapRejectedByPolicy");

    // after 16 minutes the late cap applies: 500 allowed, 6,000 rejected
    await page.getByLabel("Minutes to advance").fill("16");
    await page.getByTestId("enf-warp").click();
    await expect(page.getByText(/Expected at minute 1[6-9]/)).toBeVisible({ timeout: 60_000 });
    await page.getByTestId("enf-amount").fill("500");
    await page.getByTestId("enf-swap").click();
    await expect(page.getByTestId("enf-result")).toHaveAttribute("data-allow", "true", { timeout: 120_000 });
    await page.getByTestId("enf-amount").fill("6000");
    await page.getByTestId("enf-check").click();
    await expect(page.getByTestId("enf-result")).toHaveAttribute("data-allow", "false", { timeout: 120_000 });

    // Inspect: independent byte comparison from the pool page link
    await page.getByRole("link", { name: "Inspect circuit" }).click();
    await expect(page.getByTestId("insp-gates")).toHaveText("141", { timeout: 120_000 });
    await expect(page.getByTestId("netlist-match")).toHaveAttribute("data-ok", "true");

    // Pools list shows the binding (from events)
    await page.getByRole("link", { name: "Pools" }).first().click();
    await expect(page.getByTestId("pool-table")).toBeVisible({ timeout: 120_000 });
  });
});
