import fs from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "@playwright/test";
import { executeSwap, forkAvailable, resetFork, rpc, runStep } from "./helpers";
import { injectForkWallet, walletSent } from "./injected-wallet";

/**
 * Scope B in the browser, LOCAL fork, through the app's INJECTED-WALLET path (window.ethereum; every
 * transaction is signed by the wallet and broadcast raw). Official Uniswap v4 periphery: Permit2, PositionManager,
 * Universal Router 2.1.2, V4Quoter. Seeded fixture pool: Launch Guard, 100 units early, 5,000 after tMin minutes.
 *   allowed swap -> rejected swap (no tx, balances unchanged) -> add liquidity -> deadline expiry caught before
 *   broadcast -> remove + burn -> time advance -> Launch Guard after the window.
 * Instrumented: per-phase timings, page errors, failed requests, and the list of wallet-signed tx hashes.
 */
const root = path.resolve(__dirname, "../..");
const fixtureFile = path.join(root, "deployments/fixture.json");
const evidenceFile = path.join(root, "logs/scopeb-browser-evidence.json");
const DEV = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266";

const nonce = async () => Number(await rpc<string>("eth_getTransactionCount", [DEV, "latest"]));
const balanceText = (page: Page) => page.getByTestId("balances").first().innerText();

test.describe("Scope B: liquidity and trading with a browser wallet (local fork)", () => {
  let fx: { poolId: string; tMin: number };
  test.beforeAll(async () => {
    test.skip(!(await forkAvailable()), "local fork not running (scripts\\local-fork.ps1)");
    test.skip(!fs.existsSync(fixtureFile), "fixture not seeded");
    fx = JSON.parse(fs.readFileSync(fixtureFile, "utf8"));
    await resetFork();
  });

  test("swap, reject, add liquidity, deadline, remove, time window", async ({ page }) => {
    test.setTimeout(900_000);
    const t0 = Date.now();
    const marks: { t: number; what: string }[] = [];
    const mark = (what: string) => {
      marks.push({ t: Math.round((Date.now() - t0) / 100) / 10, what });
      console.log(`[${marks.at(-1)!.t}s] ${what}`);
    };
    page.on("pageerror", (e) => console.log("[pageerror]", e.message));
    page.on("requestfailed", (r) => console.log("[requestfailed]", r.url(), r.failure()?.errorText));

    await injectForkWallet(page);
    await page.goto(`/explorer?pool=${fx.poolId}`);
    await expect(page.getByTestId("pool-policy")).toContainText("Launch Guard", { timeout: 60_000 });
    await page.getByTestId("connect").click();
    await page.getByTestId("connect-injected").click();
    await expect(page.getByTestId("wallet-account")).toBeVisible();
    await expect(page.getByTestId("balances").first()).not.toContainText("reading", { timeout: 60_000 });
    mark("pool page loaded, browser wallet connected");

    // 1. allowed swap: quote, Permit2 approvals, execute through the Universal Router
    await executeSwap(page, "50");
    mark(`50 sold: ${await page.getByTestId("swap-result").innerText()}`);

    // 2. policy-violating swap: rejected at the quote, no transaction, balances unchanged
    const n0 = await nonce();
    const bal0 = await balanceText(page);
    await page.getByTestId("enf-amount").fill("500");
    await page.getByTestId("enf-check").click();
    await expect(page.getByTestId("enf-result")).toHaveAttribute("data-allow", "false", { timeout: 60_000 });
    await expect(page.getByTestId("enf-result")).toContainText("SwapRejectedByPolicy");
    await expect(page.getByTestId("step-swap")).toHaveCount(0);
    expect(await nonce()).toBe(n0);
    expect(await balanceText(page)).toBe(bal0);
    mark("500 rejected by the circuit at the quote; nonce and balances unchanged");

    // 3. add liquidity (full range) through the PositionManager; NFT minted to the wallet and verified
    await page.getByTestId("lp-amount").fill("100");
    await expect(page.getByTestId("lp-estimate")).toBeVisible();
    for (const s of ["step-lp0-erc20", "step-lp0-permit2", "step-lp1-erc20", "step-lp1-permit2"]) await runStep(page, s);
    await runStep(page, "step-lp-mint", page.getByTestId("lp-minted"));
    await expect(page.getByTestId("lp-minted")).toContainText("minted and verified");
    const minted = await page.getByTestId("lp-minted").innerText();
    const tokenId = minted.match(/#(\d+)/)![1];
    await expect(page.getByTestId(`position-${tokenId}`)).toContainText("owned by you", { timeout: 60_000 });
    mark(`liquidity added: ${minted.split("\n")[0]}`);

    // 4. deadline: review a swap with a 1-minute deadline, let 2 minutes of chain time pass, then sign:
    //    the re-simulation before signing catches it and nothing is broadcast
    await page.getByTestId("enf-amount").fill("10");
    await page.getByTestId("enf-deadline").fill("1");
    await page.getByTestId("enf-check").click();
    await expect(page.getByTestId("enf-result")).toHaveAttribute("data-allow", "true", { timeout: 60_000 });
    await runStep(page, "step-swap-erc20");
    await runStep(page, "step-swap-permit2");
    await page.getByTestId("step-swap-review").click();
    await expect(page.getByTestId("step-swap-send")).toBeEnabled({ timeout: 60_000 });
    await rpc("evm_increaseTime", ["0x78"]);
    await rpc("evm_mine");
    const n1 = await nonce();
    await page.getByTestId("step-swap-send").click();
    await expect(page.getByTestId("step-swap-error")).toContainText("Deadline passed", { timeout: 60_000 });
    expect(await nonce()).toBe(n1);
    mark("expired deadline caught by the pre-signing simulation; not broadcast");
    await page.getByTestId("enf-deadline").fill("10");

    // 5. remove all liquidity and burn the position NFT; tokens return to the wallet
    await runStep(page, "step-lp-remove", page.getByTestId("lp-removed"));
    await expect(page.getByTestId("lp-removed")).toContainText(`#${tokenId} and NFT burned`, { timeout: 60_000 });
    await expect(page.getByTestId(`position-${tokenId}`)).toHaveCount(0, { timeout: 60_000 });
    mark(`liquidity removed: ${(await page.getByTestId("lp-removed").innerText()).split("\n")[0]}`);

    // 6. Launch Guard after the window: 500 allowed and executed, 6,000 rejected
    await page.getByLabel("Minutes to advance").fill(String(fx.tMin + 1));
    await page.getByTestId("enf-warp").click();
    const minuteNow = async () => Number((await page.getByText(/at minute [\d,]+/).innerText()).match(/minute ([\d,]+)/)![1].replace(/,/g, ""));
    await expect.poll(minuteNow, { timeout: 60_000 }).toBeGreaterThan(fx.tMin);
    await executeSwap(page, "500");
    await page.getByTestId("enf-amount").fill("6000");
    await page.getByTestId("enf-check").click();
    await expect(page.getByTestId("enf-result")).toHaveAttribute("data-allow", "false", { timeout: 60_000 });
    mark("after the window: 500 executed, 6,000 rejected");

    const sent = await walletSent(page);
    const receipts = await Promise.all(sent.map((h) => rpc<{ status: string; to: string; gasUsed: string }>("eth_getTransactionReceipt", [h])));
    fs.mkdirSync(path.dirname(evidenceFile), { recursive: true });
    fs.writeFileSync(
      evidenceFile,
      JSON.stringify(
        {
          warning: "LOCAL ANVIL FORK OF X LAYER. Not mainnet. Signed by the injected EIP-1193 test wallet (anvil key #0).",
          at: new Date().toISOString(),
          marks,
          walletSignedTransactions: sent.map((h, i) => ({ hash: h, to: receipts[i]?.to, status: receipts[i]?.status, gasUsed: receipts[i] ? Number(receipts[i].gasUsed) : undefined })),
        },
        null,
        2,
      ),
    );
    expect(receipts.every((r) => r?.status === "0x1")).toBe(true);
    mark(`${sent.length} wallet-signed transactions, all succeeded; evidence in logs/scopeb-browser-evidence.json`);
  });
});
