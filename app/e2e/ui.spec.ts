import { expect, test } from "@playwright/test";
import { connectLocal, forkAvailable, resetFork } from "./helpers";

test.describe("policy configuration validation", () => {
  test("out-of-range cap is rejected with an inline error and no circuit", async ({ page }) => {
    await page.goto("/studio?t=sizeCap&k=1000");
    await expect(page.getByTestId("gate-count")).toHaveText("42 NAND");
    await page.getByTestId("param-k").fill("65535");
    await expect(page.getByRole("alert").first()).toContainText("between 0 and 65,534");
    await expect(page.getByTestId("gate-count")).toHaveCount(0);
  });

  test("launch guard: post-launch cap below window cap is rejected", async ({ page }) => {
    await page.goto("/studio?t=launchGuard&kEarly=500&tMin=15&kLate=100");
    await expect(page.getByText("should not be smaller than the launch-window cap").first()).toBeVisible();
  });

  test("unit with more precision than the token's decimals is rejected", async ({ page }) => {
    await page.goto("/studio?t=sizeCap&k=10&d1=6&u1=0.0000001");
    await expect(page.getByText("More precision than the token's 6 decimals").first()).toBeVisible();
  });

  test("template switch recompiles (Directional Cap = 46 gates)", async ({ page }) => {
    await page.goto("/studio?t=sizeCap&k=1000");
    await page.getByTestId("tpl-directionalCap").check();
    await expect(page.getByTestId("gate-count")).toHaveText("46 NAND");
  });
});

test.describe("simulator", () => {
  test("explains a launch-window rejection and an allow after the window", async ({ page }) => {
    await page.goto("/simulate?t=launchGuard&kEarly=100&tMin=15&kLate=5000&s0=LAUNCH&d0=18&u0=1&s1=dUSD&d1=6&u1=0.05");
    await page.getByTestId("sim-amount").fill("500");
    await page.getByTestId("sim-minutes").fill("3");
    await expect(page.getByTestId("local-verdict")).toContainText("Swap rejected");
    await page.getByTestId("sim-minutes").fill("15");
    await expect(page.getByTestId("local-verdict")).toContainText("Swap allowed");
  });

  test("exact output measures the output token (dUSD units)", async ({ page }) => {
    await page.goto("/simulate?t=sizeCap&k=100&s0=LAUNCH&d0=18&u0=1&s1=dUSD&d1=6&u1=0.05");
    await page.getByTestId("sim-type").selectOption("out");
    // selling LAUNCH for an exact 5 dUSD = 100 units of 0.05 dUSD: allowed; 5.01 dUSD = 101 units (rounded up): rejected
    await page.getByTestId("sim-amount").fill("5");
    await expect(page.getByTestId("local-verdict")).toContainText("allowed");
    await page.getByTestId("sim-amount").fill("5.01");
    await expect(page.getByTestId("local-verdict")).toContainText("rejected");
  });
});

test.describe("wallet and network state", () => {
  test("defaults to the local fork with a visible local banner", async ({ page }) => {
    await page.goto("/");
    await expect(page.getByTestId("network-banner")).toContainText("LOCAL FORK");
  });

  test("switching to mainnet shows the read-only banner and disables writes", async ({ page }) => {
    await page.goto("/publish?t=sizeCap&k=1000");
    await page.getByTestId("network-select").selectOption("mainnet");
    await expect(page.getByTestId("network-banner")).toContainText("Transactions are disabled on mainnet");
    await expect(page.getByText("The policy hook is not deployed on X Layer mainnet")).toBeVisible();
  });

  test("local test account disconnects when leaving the local network", async ({ page }) => {
    test.skip(!(await forkAvailable()), "local fork not running");
    await page.goto("/studio");
    await connectLocal(page);
    await page.getByTestId("network-select").selectOption("mainnet");
    await expect(page.getByTestId("connect")).toBeVisible();
  });
});

test.describe("transaction failure handling (local fork, real contracts)", () => {
  test.beforeAll(async () => {
    if (await forkAvailable()) await resetFork();
  });
  test("a policy-violating swap's simulation shows the decoded rejection before signing", async ({ page }) => {
    test.skip(!(await forkAvailable()), "local fork not running");
    // binding a circuit id that does not exist on a real processor must be refused by simulation, not sent
    await page.goto("/publish?t=sizeCap&k=1000&s0=LAUNCH&d0=18&u0=1&s1=dUSD&d1=6&u1=0.05&processor=0xB57A16b229594393D6aed95FD3279442c470De8d&circuit=999999");
    await connectLocal(page);
    await expect(page.getByText("was not found on this processor")).toBeVisible({ timeout: 120_000 });
    await expect(page.getByTestId("step-bind-review")).toBeDisabled();
  });
});

test.describe("circuit verification (live X Layer mainnet read)", () => {
  test("reads a third-party mainnet circuit and refuses to call it a match for an unrelated template", async ({ page }) => {
    await page.goto("/inspect?t=sizeCap&k=1000&processor=0xB57A16b229594393D6aed95FD3279442c470De8d&circuit=1");
    await page.getByTestId("network-select").selectOption("mainnet");
    await page.getByTestId("insp-load").click();
    // TapeGate circuit 1: 32 inputs, 208 gates (published by a third party)
    await expect(page.getByTestId("insp-gates")).toHaveText("208", { timeout: 60_000 });
    await expect(page.getByTestId("netlist-match")).toHaveAttribute("data-ok", "false");
  });
});
