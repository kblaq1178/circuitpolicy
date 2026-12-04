import fs from "node:fs";
import path from "node:path";
import { expect, type Locator, type Page } from "@playwright/test";

export const LOCAL_RPC = "http://127.0.0.1:8545";

export async function rpc<T = unknown>(method: string, params: unknown[] = []): Promise<T> {
  const r = await fetch(LOCAL_RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result as T;
}

export async function forkAvailable(): Promise<boolean> {
  try {
    return (await rpc<string>("eth_chainId")) === "0x7a69";
  } catch {
    return false;
  }
}

const BASELINE = path.resolve(__dirname, "../../deployments/fork-baseline.json");

/**
 * Revert the fork to the clean baseline recorded by scripts\local-fork.ps1 (deployments + fixture, nothing else),
 * then re-arm it (anvil consumes a snapshot on revert). Called BEFORE fork tests, so state left by an interrupted
 * run (afterAll never ran) cannot break the next run.
 */
export async function resetFork(): Promise<void> {
  if (!fs.existsSync(BASELINE)) throw new Error("No fork baseline: start the fork with scripts\\local-fork.ps1");
  const { snapshot } = JSON.parse(fs.readFileSync(BASELINE, "utf8"));
  const ok = await rpc<boolean>("evm_revert", [snapshot]);
  if (!ok) throw new Error(`Fork baseline snapshot ${snapshot} is gone (anvil restarted?): rerun scripts\\local-fork.ps1`);
  const next = await rpc<string>("evm_snapshot");
  fs.writeFileSync(BASELINE, JSON.stringify({ snapshot: next, warning: "LOCAL ANVIL FORK ONLY" }, null, 2));
}

export async function connectLocal(page: Page) {
  await page.getByTestId("connect").click();
  await page.getByTestId("connect-local").click();
  await expect(page.getByTestId("wallet-account")).toContainText("anvil#0");
}

/** Review → wait for simulation → Sign & send → wait until the step is confirmed. */
export async function runStep(page: Page, id: string, doneWhen?: Locator) {
  const step = page.getByTestId(id);
  await expect(step).toBeVisible({ timeout: 120_000 });
  const review = page.getByTestId(`${id}-review`);
  // Wait for the step to SETTLE before branching: while the page's chain reads are in flight the review button
  // renders disabled, and a step can then turn out to be "not needed" (its button disappears).
  const settled = page
    .locator(`[data-testid="${id}"][data-phase="done"]`)
    .or(step.getByText("not needed"))
    .or(review.and(page.locator(":enabled")));
  await expect(settled.first()).toBeVisible({ timeout: 120_000 });
  if ((await step.getAttribute("data-phase")) === "done") return;
  if (await step.getByText("not needed").isVisible()) return;
  await review.click();
  const send = page.getByTestId(`${id}-send`);
  await expect(send.or(page.getByTestId(`${id}-simerror`)).first()).toBeVisible({ timeout: 120_000 });
  await expect(page.getByTestId(`${id}-send`).and(page.locator(":enabled")).or(page.getByTestId(`${id}-simerror`)).first()).toBeVisible({ timeout: 120_000 });
  if (await page.getByTestId(`${id}-simerror`).isVisible()) throw new Error(`${id}: ${await page.getByTestId(`${id}-simerror`).innerText()}`);
  await expect(send).toBeEnabled();
  await send.click();
  // Some steps unmount when they complete (e.g. a swap invalidates its own quote): then `doneWhen` is the signal.
  if (doneWhen) await expect(doneWhen.or(page.locator(`[data-testid="${id}"][data-phase="done"]`)).first()).toBeVisible({ timeout: 120_000 });
  else await expect(step).toHaveAttribute("data-phase", "done", { timeout: 120_000 });
}

/** Trade panel: get an on-chain quote (no transaction). Resolves to the verdict shown ("true"/"false"/"undefined"). */
export async function quoteSwap(page: Page, amount: string): Promise<string> {
  await page.getByTestId("enf-amount").fill(amount);
  await page.getByTestId("enf-check").click();
  const res = page.getByTestId("enf-result");
  await expect(res).toBeVisible({ timeout: 120_000 });
  await expect(page.getByTestId("enf-check")).toBeEnabled({ timeout: 120_000 });
  return (await res.getAttribute("data-allow")) ?? "";
}

/** Trade panel: quote, Permit2 approvals and Universal Router execution; asserts the swap executed. */
export async function executeSwap(page: Page, amount: string) {
  expect(await quoteSwap(page, amount)).toBe("true");
  await runStep(page, "step-swap-erc20");
  await runStep(page, "step-swap-permit2");
  await runStep(page, "step-swap", page.getByTestId("swap-result"));
  await expect(page.getByTestId("swap-result")).toContainText("Swap executed");
}

/** Liquidity panel: full-range deposit sized by `amount0` of token0, minted through the PositionManager. */
export async function addLiquidity(page: Page, amount0: string) {
  await page.getByTestId("lp-amount").fill(amount0);
  await expect(page.getByTestId("lp-estimate")).toBeVisible({ timeout: 60_000 });
  for (const s of ["step-lp0-erc20", "step-lp0-permit2", "step-lp1-erc20", "step-lp1-permit2"]) await runStep(page, s);
  await runStep(page, "step-lp-mint", page.getByTestId("lp-minted"));
  await expect(page.getByTestId("lp-minted")).toContainText("minted and verified");
}
