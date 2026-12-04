# CircuitPolicy — owner review guide (LOCAL fork)

Everything in this guide runs against an **anvil fork of X Layer on your own machine** (chain id 31337,
`http://127.0.0.1:8545`). Nothing reaches mainnet and no real funds are involved. The amber banner at the top of
every page ("LOCAL FORK — …") confirms it.

## 1. Start

Two PowerShell windows, from the repository root `<repo>`:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\local-fork.ps1
```
Wait for `LOCAL FORK READY (not mainnet)` (about 4–5 minutes: the fork fetches state from the X Layer RPC). Keep
this window open; Ctrl+C stops the fork.

```powershell
cd app; npm run build; npm run start
```
Open **http://localhost:3000**.

If both are already running, just open the URL.

## 2. Routes

| Route | What to look at |
|---|---|
| `/` | Product overview, how it works, trust assumptions (unaudited, factory upgradeability) |
| `/studio` | Policy Studio: pick a template (Size Cap, Directional Cap, Launch Guard), set parameters and token units; compiles to a NAND netlist live (gate count, description) |
| `/simulate` | Simulator: evaluate the netlist locally for any trade; on the network selected, the live TapeOut `eval` of a published circuit |
| `/inspect` | Circuit Inspector: read any circuit from chain, recover the template parameters from bytes alone, byte-compare with a recompile |
| `/publish` | Publish & Bind: approve factory, create processor, approve and mint gates, tape out, verify the netlist byte-for-byte, bind the policy and create the pool in one transaction |
| `/explorer` | Pools: every pool created through the hook (from events). Open a pool for its binding, **Trade** and **Liquidity** |
| `/explorer?pool=0x97b2be80358861b0942d969da5b9ab7e4d07a92d9164b4f5cd371360291b8363` | The seeded fixture pool (LAUNCH/dUSD, 1 % tier, Launch Guard: ≤ 100 LAUNCH-units for 10,080 min, then ≤ 5,000) |

## 3. Quick tour with the local demonstration account

**Connect → Local fork test account.** That is anvil's public test account #0, unlocked inside anvil: the node
signs, there is no wallet dialog, and the app never sees a key. Fine for a fast walkthrough; for genuine wallet
dialogs use §4.

1. **Trade** (fixture pool page): amount 50, *Get quote* → green "Allowed", expected output. Run the three steps
   (approve, Permit2, Swap); each opens a review panel with contract, function, arguments and gas before *Sign & send*.
   Result: balance changes from the receipt.
2. Amount **500** → *Get quote* → red "Rejected by the pool's policy: SwapRejectedByPolicy…". No swap step is
   offered; nothing is sent.
3. **Liquidity**: amount 100 LAUNCH, full range → estimate → approvals → *Add liquidity* → "Position #… minted and
   verified" (owner = your wallet). It appears under *Your positions*.
4. **Remove**: in the position row, 100 % with *Burn* → tokens return; the NFT is gone.
5. **Time window**: *Local time control* → advance 10,081 minutes → quote 500 → allowed; 6,000 → rejected.
6. **Full product flow**: `/studio` → Launch Guard (e.g. 100 / 15 min / 5,000, LAUNCH 18 dec unit 1, dUSD 6 dec
   unit 0.05) → *Publish this policy* → run steps 1–6 (use the two local token addresses shown in
   `app/public/deployments/local.json`, `token0`/`token1`) → *Open the pool page* → Liquidity, then Trade.
7. **Inspect**: *Inspect circuit* on any pool page → gates, recovered parameters, "byte-identical".

## 4. Real browser wallet on the fork (disposable account)

Use a **separate browser profile** with a **fresh** wallet extension install, so your production wallet is never
unlocked in the same browser. Never import your production recovery phrase or keys.

1. **Profile.** Chrome/Edge → profile menu → *Add* → new profile. Install MetaMask, Rabby or OKX Wallet there.
2. **New disposable wallet.** *Create a new wallet* (new recovery phrase, used only for this test). Copy its
   address (public; that is all the next step needs).
3. **Add the fork network** in the extension (MetaMask: *Networks → Add network → Add manually*):
   * Network name: `X Layer fork (local)`
   * RPC URL: `http://127.0.0.1:8545`
   * Chain ID: `31337`
   * Currency symbol: `OKB`
   * Block explorer: leave empty
   The wallet may warn that chain 31337 is usually "Localhost" or that the symbol differs; that is expected.
4. **Fund it on the fork** (local only; refuses any other chain):
   ```powershell
   powershell -ExecutionPolicy Bypass -File scripts\fund-review-wallet.ps1 -Address 0xYourDisposableAddress
   ```
   Gives 10 local OKB, 1,000,000 LAUNCH, 1,000,000 dUSD and 1,000 BEM. Optional: *Import tokens* in the wallet
   with the `token0`/`token1`/`bem` addresses from `app/public/deployments/local.json`.
5. **Connect.** App network selector: *Local fork*. *Connect → Browser wallet* → approve the connection in the
   extension. If asked, approve switching to chain 31337. The header shows your address.
6. **Verify, step by step** (fixture pool page, or a pool you create in §3.6 with this wallet):

| Check | Do | Expect |
|---|---|---|
| Confirmation dialog | Trade 50 → step 1 *Review* → *Sign & send* | The extension opens: `approve` on LAUNCH, spender Permit2, the exact amount (not unlimited) |
| Permit2 | step 2 | Extension shows a call to `0x0000…78BA3` (Permit2) `approve` |
| Swap | step 3 | Call to `0x1cd1…E61E` (Universal Router); after confirming, "Swap executed" with balance changes; the wallet's activity lists the tx |
| Rejection | quote 500 | Red rejection; **the extension never opens**; balances unchanged |
| Liquidity | amount 100 → approvals → mint | Dialogs for both tokens, then `modifyLiquidities` on `0xcF1E…458b`; "Position #… minted and verified" |
| Deadline | amount 10, deadline 1 min, *Get quote*, approvals, *Review* the swap; then in a terminal run `cast rpc evm_increaseTime 120 --rpc-url http://127.0.0.1:8545` and `cast rpc evm_mine --rpc-url http://127.0.0.1:8545`; then *Sign & send* | "Deadline passed…", **no wallet dialog**, nothing sent |
| User rejection | any step → *Reject* in the extension | "You rejected the request in your wallet. Nothing was sent." |
| Recovery | position row → 100 % + burn | Tokens back in the wallet; position gone |
| Network guard | switch the extension to another network | The app asks you to switch back; steps are disabled |

**Notes**
* After the fork restarts (or a test resets it), MetaMask may keep a stale nonce: *Settings → Advanced → Clear
  activity tab data*.
* Running the automated fork tests resets the fork to its baseline and removes your review wallet's funding; run
  step 4 again afterwards.
* Gate minting (Publish step 4) needs an account that can receive ERC-1155 tokens; a fresh wallet account can.

## 5. Mainnet mode (read-only)

The network selector's *X Layer mainnet* reads live chain data, including the deployed hook, circuit 1 and the bound
(empty) USDT/WOKB pool. Mainnet transactions stay disabled unless a build sets `NEXT_PUBLIC_ENABLE_MAINNET_WRITES`
(`docs/history/MAINNET-PLAN.md`, `docs/deployment/RELEASE.md`).
