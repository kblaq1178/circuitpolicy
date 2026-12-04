# CircuitPolicy — final report (Phase 5, updated for Phase 6A Scope B, 2026-12-04)

> **Historical record.** Written during development, before the X Layer mainnet deployment of 2026-12-04, and kept
> unchanged as history. Statements such as "nothing is deployed" describe that time. The current deployment is in
> the [README](../../README.md#x-layer-mainnet-deployment) and [`deployments/mainnet/`](../../deployments/mainnet/).


**Status in one line:** a working MVP on a **local X Layer fork**. Contracts, web app and the full demo
workflow are verified end to end against the real TapeOut factory and the real Uniswap v4 PoolManager.
**Nothing is deployed to mainnet, no funds were spent, no outreach has been sent, and there is no audit.**

## 1. MVP scope (delivered)

One reusable Uniswap v4 hook (`TapeOutPolicyHook`) enforces a per-pool trading policy. The policy is compiled
to a NAND netlist, published permanently as a TapeOut circuit, and evaluated by STATICCALL on every swap.

| Area | Delivered |
|---|---|
| Contracts | `bindAndInitialize`: binding and pool creation in one call (no front-run window); direct `initialize` is always rejected; bounded adapter constructor; per-token units; fail-closed gas handling |
| Templates | Size Cap, Directional Cap, Launch Guard (time-windowed cap) |
| Web app | Landing, Policy Studio, Simulator, Circuit Inspector, Publish & Bind, Pools/Explorer with Enforcement |
| Demo workflow | Configure → Compile → Verify → Publish → Bind → Enforce → Inspect, on the local fork, automated in Playwright |
| Tooling | `scripts\local-fork.ps1` (fork, deploy, fund, fixture, baseline snapshot, logs); `DeployMainnet.s.sol` (simulation by default, broadcast only with explicit approval) |
| Docs | `docs/verification/VERIFICATION-4B.md` (evidence), `docs/deployment/DEPLOYMENT.md`, `app/README.md` |

Out of scope by design: a general circuit compiler, a marketplace, a token, invented metrics, and any call other
than STATICCALL to factory-recognised TapeOut processors.

## 2. Test results (all local; 2026-12-04)

| Suite | Result |
|---|---|
| `forge test` | **61 / 61** (5 suites; the 45 baseline tests included) |
| `npm test` (vitest) | **36 / 36** |
| `npm run test:fork` (Pool Explorer data path, real contracts) | **7 / 7** |
| Playwright, all specs, production build | **26 pass, 1 skipped by design**. The full workflow passes; the Explorer spec failed once on a test-side parser and passed alone after the fix |
| `tsc` / ESLint | clean / 0 errors (8 known warnings) |

`docs/verification/VERIFICATION-4B.md` §5.1 records the seven root causes found and fixed in this pass, with evidence. Two
were real application bugs:

- The Swap button broadcast policy-rejected swaps. It now simulates first, and a rejected swap is never sent.
- The mobile header overflowed the screen, so the menu could not be tapped.

## 3. Verified functionality (local fork, real contracts)

* Policy compiled in the browser is **byte-identical** to the Solidity compiler (both directions).
* Publication through the live TapeOut factory: processor, gates and tape-out. The on-chain netlist is
  re-read and byte-compared.
* `bindAndInitialize` stores processor, circuit, units and netlist hash, and emits `PolicyBound`.
* Enforcement: allowed swaps execute; violating swaps revert with a decoded `SwapRejectedByPolicy`.
  Time-window behaviour is verified by advancing fork time.
* The Inspector recovers template parameters from bytes alone and proves them by recompilation.
* The Explorer lists bindings from events only. No cached or invented data.

## 4. Known limitations

* EIP-7702-delegated wallets without `onERC1155Received` cannot receive gate mints (ERC-1155).
* Native-OKB pools are not supported for liquidity or trading in the app (use WOKB).
* Mainnet pool discovery needs an indexer (not built); local discovery reads events from the fork block.
* Three templates only.
* Fork start-up takes about 4–5 minutes because of upstream RPC latency during forge simulation.

## 5. Security risks and trust assumptions

* **No audit.** Not production-ready, and it must not be presented as audited or production-secure.
* TapeOut factory is UUPS-upgradeable (3-of-5 Safe). `isCPU` is trusted **at bind time only**; existing
  bindings are unaffected by upgrades.
* Processors are beacon proxies; the beacon owner is `0x0` (appears frozen; verified at bytecode level only).
* The first caller of `bindAndInitialize` for a PoolKey becomes its creator. Traders must check the recorded
  creator and circuit, which the app shows.
* The hook has no owner, no setters and holds no funds. It only STATICCALLs the bound processor and fails closed.

## 6. Deployment readiness

* Mainnet hook deployment: **simulated only** (1,402,189 gas). Not broadcast. `DeployMainnet.s.sol` refuses to
  broadcast unless `CONFIRM_MAINNET_DEPLOY=I_APPROVE` is set **and** `--broadcast` is passed, using the
  operator's own signer.
* Cost estimate (from `docs/deployment/DEPLOYMENT.md` §3): hook about $0.002–0.005 in OKB gas; processor 0.1 BEM; demo
  circuit gates 0.0241 BEM; publication 0.0013 OKB per circuit; total OKB **below 0.002**. BEM market price
  not checked.
* **Needs the owner's explicit approval** before any mainnet transaction. The frontend can go on any static/Node
  host; mainnet writes stay disabled until `NEXT_PUBLIC_ENABLE_MAINNET_WRITES` is set after deployment.

## 7. Commercial status

* **No contact has been made. No customer interest exists to report.** Commercial validation is planned outside this repository.

## 8. Demo readiness

Ready for a **local** demo. Always say on screen that it is a local fork.
```powershell
cd <repo>
powershell -ExecutionPolicy Bypass -File scripts\local-fork.ps1
```
```powershell
cd <repo>\app
npm run build
npm run start
```
Then: Studio (Launch Guard 100 → 5,000 after 15 min) → Publish & Bind → Pools → Enforce (50 allowed,
500 rejected, advance 16 min, 500 allowed) → Inspect. The fixture pool (1% tier) is available immediately
as a fallback.

## 9. Critical path to the deadline (Dec 7 2026, 23:59 UTC)

1. **Dec 4–5:** record the demo video from the local fork, and decide on mainnet deployment.
2. **Dec 5–6:** if the owner approves, deploy the hook to mainnet with their own signer, publish one real
   circuit, and switch `NEXT_PUBLIC_ENABLE_MAINNET_WRITES` on. Otherwise submit as a local-fork MVP, stated as such.
3. **Dec 6:** send the outreach drafts (owner) and log replies.
4. **Dec 7:** submit. Freeze code by midday UTC.

## 10. Phase 6A — Scope B (real liquidity and swaps through Uniswap's official periphery)

**Architecture.** No contract change. The hook stays as deployed-for-fork; the app now talks to Uniswap's official
X Layer v4 periphery (addresses and checks in `docs/history/MAINNET-PLAN.md` §0):

```
Browser wallet ──► Permit2 (exact amount, 30-min expiry) ──► PositionManager.modifyLiquidities ──► PoolManager   (liquidity: no hook call; the hook only has beforeInitialize/beforeSwap)
              └──► Permit2 ──► UniversalRouter 2.1.2.execute(V4_SWAP) ──► PoolManager.swap ──► hook.beforeSwap ──STATICCALL──► TapeOut processor.eval
V4Quoter (eth_call) ── same swap path in simulation: the policy verdict is known before any transaction
```

* `app/src/lib/uniswap.ts`: addresses, ABIs, bigint ports of TickMath / SqrtPriceMath / LiquidityAmounts
  (checked against forge vectors), calldata for mint, decrease(+burn), and exact-in/out single swaps (v2 router layout,
  measured against the deployed bytecode).
* `app/src/components/PoolActions.tsx`: **Trade** (quote with decoded policy verdict, slippage, deadline, Permit2
  approvals, swap, receipt-based balance deltas, OKLink links on mainnet) and **Liquidity** (full/custom range, estimate,
  balance check, approvals, mint to the user's wallet, position verification, positions list, remove/burn).
* Every transaction: review panel → simulation → **re-simulation immediately before signing** (new in TxStep) → send.
  Policy rejections, slippage, deadline and minimum-amount failures are decoded in plain language and not broadcast.
* Publish & Bind no longer adds liquidity through the v4-core test router; the pool page does it through the
  PositionManager.
* The local wallet transport never retries a send (a retried `eth_sendTransaction` could broadcast twice).

**Results (local fork; 2026-12-04).**

| Suite | Result |
|---|---|
| `forge test` | **72 / 72** (61 + 11 Scope B in `test/TapeOutScopeB.t.sol`) |
| `npm test` | **46 / 46** (36 + 10 Uniswap math/calldata) |
| `test/integration/uniswap.fork.test.ts` | **9 / 9** on the second run. First run: 6 / 9; the 3 failures were HTTP timeouts on `eth_sendTransaction` (fork cold-state latency), no assertion failures; the transport policy was then fixed as above |
| `e2e/scopeb.spec.ts` (injected EIP-1193 wallet, raw signed txs) | **pass** (4th run; earlier runs failed on test-side issues, details in `docs/verification/VERIFICATION-4B.md` §7): swap, rejection, liquidity, deadline, remove/burn, time window; 14 signed txs, all succeeded |
| `npm run test:fork` (both fork files, final run) | **16 / 16** |
| Playwright, all specs, production build (final run) | **27 pass, 1 skipped by design** (8.6 min) |
| `tsc` / ESLint | clean / 0 errors |

**Not yet done:** a manual run with a real wallet extension (OKX Wallet / MetaMask / Rabby) on the fork; any mainnet transaction. Mainnet plan, funding and approval checkpoints: `docs/history/MAINNET-PLAN.md`.
