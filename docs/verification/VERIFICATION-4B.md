# VERIFICATION 4B — reusable TapeOut policy hook (local X Layer fork)

> **Local-fork evidence.** Every result below comes from a local fork of X Layer; addresses created here exist only
> on the fork. The X Layer mainnet deployment is recorded separately in the
> [README](../../README.md#x-layer-mainnet-deployment) and [`deployments/mainnet/`](../../deployments/mainnet/).


All results in this file come from **local Foundry execution against a fork of X Layer mainnet**
(chain id 196, pinned block **77,561,888**, RPC `https://rpc.xlayer.tech`). Nothing was deployed to
mainnet and no mainnet transaction was broadcast. Addresses created during the tests exist only on the fork.

## 1. Toolchain and compiler configuration

| Item | Value |
|---|---|
| Foundry (forge / anvil) | 1.10.1, commit `7c15a1dd0ca75f2b4d6d7961ac55aacbe5cf6378` (build 2026-11-26) |
| Solidity | 0.8.26, `evm_version = "cancun"` |
| Pipeline | **`via_ir = true`, `optimizer = true`, `optimizer_runs = 200`** (now in `foundry.toml`; previously passed as `--via-ir --optimize`) |
| Test gas limit | `gas_limit = u64::MAX`, `disable_block_gas_limit = true` (needed by the 65,536-case exhaustive test) |
| Fuzz | 256 runs per fuzz test |
| OS / shell | Windows 10, PowerShell 5.1 |

Without the IR pipeline the suite fails with stack-too-deep; with it, 64 Solidity files compiled in Phase 4B.

### Dependency metadata (recorded accurately, including what is unknown)

| Dependency | What is known | What is NOT known |
|---|---|---|
| `lib/v4-core` | git commit **`bea7f6d1c11cd5dc4f0d5151ffa37a1c239feee6`** (2026-10-23, "chore(ci): move Node/Bun CI pins to patched releases (#1079)") | — |
| `lib/forge-std` | `package.json` version **1.17.0** | no commit hash: `lib/forge-std` is not a git checkout (no `.git`), so the exact commit cannot be recorded from the workspace |
| `lib/v4-core/lib/*` (forge-std, openzeppelin, solmate) | vendored by v4-core at the commit above | not independently pinned |

Forge 1.10.1 prints a remapping notice (`solmate/` now resolves only inside `lib/v4-core/`); it does not affect our sources, which do not import solmate.
The project root is not a git repository, so there is no commit for our own sources either.

## 2. Phase 4B results (as reported, preserved verbatim)

| Suite | Result |
|---|---|
| `test/TapeOutStaticcall.t.sol` — STATICCALL feasibility, upgrade paths | 9 / 9 |
| `test/TapeOutV4Hook.t.sol` — real v4 swaps with the TapeGate circuit | 14 / 14 |
| `test/TapeOutHardening.t.sol` — rounding, fuzz equivalence, int256.min, return bomb, events | 8 / 8 |
| `test/TapeOutPolicyHook.t.sol` — CREATE2, own processor, 3 circuits, swaps, binding | 14 / 14 |
| **Total** | **45 passed, 0 failed, 0 skipped**; 3 fuzz tests × 256 runs; exhaustive size-cap check over 65,536 inputs |

### CREATE2 (fork only)

| Item | Phase 4B value |
|---|---|
| Deployer | `0x4e59b44847b379578588920cA78FbF26c0B4956C` (standard deterministic deployer, present on X Layer) |
| Mined salt | 215 |
| Local hook address | `0x8C3173A00750af45DC494f108Ee8a9eFD1612080` — **local fork only, not on mainnet** |
| Runtime bytecode | 4,600 bytes |
| Permission bits | `BEFORE_INITIALIZE` \| `BEFORE_SWAP` |

### Circuits taped out on our own processor (fork)

| # | Template | Inputs | Outputs | Gates | Netlist keccak (from `app/test/fixtures/solidity-netlists.json`) |
|---|---|---|---|---|---|
| 1 | Size Cap `sizeLe(1000)` | 16 | 1 | 42 | `0x912452193fa18f97adefa4ca0d048d25cd49ad6bdb3ad88a704eec1bf8abc6eb` |
| 2 | Directional Cap `sizeLeExactInDir(1000, true)` | 18 | 1 | 46 | `0xb942259595ce25dd119fe7563406dec1d240d2a6749f9dbf320a36d0a2932366` |
| 3 | Launch Guard `launchGuard(100, 15, 5000)` | 34 | 1 | 141 | `0x1a6a63b853a4122b0cbf2ec2b61833e5ca49606b1b1006f65794634500e3b898` |

On-chain `netlist(id)` was byte-identical to the compiled template for all three (test_02).

### Gas (fork, warm swap, same pool liquidity)

| Path | Gas |
|---|---|
| Hookless swap | 114,592 |
| Configurable Solidity hook (owner can change cap) | 120,938 |
| Phase 4A TapeOut hook (208-gate TapeGate circuit) | 625,572 |
| **Phase 4B reusable policy hook, 42-gate size cap** | **259,331** |

At 0.02 gwei and OKB = $85.60 (CoinMarketCap, 2026-12-01), 259,331 gas ≈ 0.0000052 OKB ≈ **$0.00044** per swap.
Circuit evaluation ≈ 57k base + ~2,290 gas per gate (measured), i.e. ~1,000× an equivalent Solidity comparison.

### Publication costs (fork, against the live factory's fee settings)

| Action | Cost |
|---|---|
| Processor creation (`createCPU`) | 0.1 BEM (`deployFee` = 10,000,000 at 8 decimals) |
| Minting 42 gates at mint price 0.0001 BEM | 0.0142 BEM = 42 × 0.0001 + 0.01 `protocolFee` |
| Circuit publication (`tapeout`) | 0.0013 OKB (`TAPEOUT_FEE` = 1.3e15 wei) |

## 3. Known limitations at the end of Phase 4B (all addressed or documented in Phase 5, §4)

1. Bind front-running: `bindPolicy` and `PoolManager.initialize` were two steps.
2. `TapeOutDecisionAdapter` constructor used high-level `staticcall`, copying unbounded return data (compiler warning).
3. "Abnormal" gas in `test_08_controlStateWriteFailsUnderStaticcall` (17,874,786,921,033,479,628 gas reported).
4. Casts (`uint8 nBytes`, `uint64` timestamp), decimals and exact-in/out semantics needed review.
5. Factory/processor trust assumptions needed to be documented for users.

---

## 4. Phase 5 changes and re-verification (2026-12-03, same fork block)

### 4.1 Contract changes

| Change | File |
|---|---|
| `bindPolicy` removed. New **`bindAndInitialize(key, sqrtPriceX96, processor, circuitId, unit0, unit1)`** stores the policy (creator = `msg.sender`, initTime = `block.timestamp`) and calls `PoolManager.initialize` in the same call. Binding and creation are atomic. | `src/TapeOutPolicyHook.sol` |
| `beforeInitialize` **always reverts** (`InitializeOnlyThroughHook`). v4-core's `Hooks.beforeInitialize` has the `noSelfCall` modifier (verified at `lib/v4-core/src/libraries/Hooks.sol:171-178` and exercised against the real deployed PoolManager on the fork), so the callback is skipped only when the hook itself initializes. Result: no pool can use this hook without a policy, and no policy can be attached to a pool someone else created. | same |
| `PolicyBound` event now includes `processor` (indexed) and `initTime`; `PolicyActivated` and the `initialized` flag were removed (a bound policy is always active). | same |
| Constructor uses bounded assembly STATICCALLs: at most 64 bytes of `circuitInfo` are copied, `eval` return data is never copied, both calls get the fixed gas budget. | `src/TapeOutDecisionAdapter.sol` |
| Reviewed casts annotated with the reason they cannot truncate (`nIn ≤ 34 ⇒ nBytes ≤ 5`; `uint64` seconds; sign-checked `int256→uint256`, `int256.min` panics fail-closed). | `src/TapeOutPolicyHook.sol`, `src/PolicyInput.sol` |

Remaining `forge lint` cast notes are in regression-only contracts (`TapeOutGateHook`, `ConfigurableSizeCapHook`) and are the same sign-checked conversions.

### 4.2 Test results after Phase 5 (full suite, `forge test`)

| Suite | Result |
|---|---|
| TapeOutStaticcall | 9 / 9 (unchanged) |
| TapeOutV4Hook | 14 / 14 (unchanged) |
| TapeOutHardening | 8 / 8 (unchanged) |
| TapeOutPolicyHook | **20 / 20** — the 14 baseline tests (test_11 and test_12 updated to the one-step API) + 6 new regressions |
| TapeOutPhase5 (new, no fork) | **10 / 10** |
| **Total** | **61 tests**; the 45 baseline tests all pass; 5 fuzz tests × 256 runs; the 65,536-case exhaustive check passes |

New regression tests:

| Test | Asserts |
|---|---|
| PolicyHook test_15 | an attacker's direct `PoolManager.initialize` is rejected before and after creation; the creator is recorded; rebinding reverts `AlreadyBound` |
| test_16 | `beforeInitialize` rejects even the PoolManager as caller |
| test_17 | binding is atomic: a failing `initialize` (price 0, unordered currencies) leaves no policy stored |
| test_18 | `PolicyBound` emits creator, processor, circuit, units, netlist hash, initTime |
| test_19 | exact-output swaps are measured in the OUTPUT token's own unit (unit0 ≠ unit1) |
| test_20 | cap boundary on a real pool: `cap × unit` passes, `cap × unit + 1 wei` is rejected (ceil rounding) |
| Phase5 p5_01/02/03 | constructor against a 200 KB `circuitInfo` return: rejected, 228,374 gas total; short return rejected; well-formed accepted |
| p5_04 | state write inside STATICCALL: capped path costs 107,370 gas (cap 100k); uncapped path burns 4,921,584 of 5,000,000 — explains test_08's "abnormal" reading |
| p5_05 | with less than cap × 64/63 gas available, `decide` reverts `InsufficientGasForCircuit` (an out-of-gas can never be read as "deny") |
| p5_06/07/08 | fuzz: input encoding never truncates, sizeUnits is ceil + saturating; max input bytes = 5 |
| p5_09 / p5_10 | compiler fixtures written for the web app; TypeScript-generated netlists read back and compared byte-for-byte to Solidity output |

### 4.3 Why test_08 reported 17,874,786,921,033,479,628 gas (issue 3)

An SSTORE inside a STATICCALL frame is an exceptional halt, and an exceptional halt consumes **all** gas
forwarded to that frame. test_08's `StaticCaller.rawStatic` forwards everything (63/64 of the test's
u64-max gas limit), so the reported number is simply "almost all of 2^64". It is EVM-correct behaviour, not a bug.
Production code never makes an uncapped call: `TapeOutEval.decide` forwards `gasLimit` (80,000 + 3,000 × gates
in the policy hook) and checks the 63/64 rule first. p5_04 pins the bound.

### 4.4 Measurements after the change (fork)

| Item | Phase 5 value | vs 4B |
|---|---|---|
| Mined CREATE2 salt (init code changed) | 12,433 | was 215 |
| Local hook address (fork only) | `0x05792e95d53a1f9f0856b8590097C96A6409E080` | — |
| Runtime bytecode | 4,428 bytes | −172 |
| Policy-hook swap, 42-gate size cap | 261,525 gas | +2,194 (slot layout of the Policy struct) |
| createCPU / 42 gates / tapeout | 0.1 BEM / 0.0142 BEM / 0.0013 OKB | unchanged |

### 4.5 Exact-input / exact-output and decimals (issue 4, reviewed)

* The size is always the **specified** amount: the input for exact-input swaps, the output for exact-output swaps.
  The specified token is token0 iff `exactInput == zeroForOne`, and it is measured in that token's unit (`unit0` or `unit1`).
* The binder chooses `unit0`/`unit1` in each token's smallest denomination. The web app derives them from the
  token's on-chain `decimals()`, refuses to bind if the decimals differ from the policy's, and keeps caps ≤ 65,534
  (65,535 is the saturation value and would never reject).
* Directional Cap requires exact input; exact-output swaps are rejected by construction (PolicyHook test_08).

### 4.6 Trust assumptions (issue 5)

| Component | Assumption | Evidence |
|---|---|---|
| TapeOut factory `0x1f09…0761` | UUPS-upgradeable, owner = Safe `0xB3D8…3138` (3 of 5). It answers `isCPU`, which the hook checks **only at bind time**. A malicious upgrade could make `isCPU` approve a non-TapeOut contract for *future* bindings; existing bindings are unaffected. | Staticcall test_09 |
| Processors | Beacon proxies; beacon `0xf70d…991C` has `owner() == 0x0`, so implementation `0x977f…9B2` appears frozen. | Bytecode-level only; source not verified |
| Policy hook | No owner, no setters, no funds; STATICCALL only, to the bound processor; fail-closed. | PolicyHook test_12, Hardening suite |
| First creator of a PoolKey | Anyone can be first to create a given key through `bindAndInitialize`. Traders must check the recorded creator (shown in the app). | test_15 |
| Audit | **None.** Not production-ready. | — |

## 5. Web app verification

| Check | Result |
|---|---|
| TypeScript compiler vs Solidity compiler, 9 fixtures (3 templates, boundary parameters) | byte-identical, both directions (vitest + forge test_p5_10) |
| Local NAND simulator vs reference semantics | size cap exhaustive (65,536), directional boundaries, launch guard 20,000 random + boundaries |
| Unit tests (`npm test`) | **36 / 36 pass** |
| Fork integration, Pool Explorer data path (`npm run test:fork`) | **7 / 7 pass** (real hook, TapeOut processor, PoolManager, StateView) |
| Browser, all specs (`npx playwright test`, production build, fork reset to baseline) | **26 pass, 1 skipped by design** (mobile-only menu test on the desktop project). Full workflow Configure → Compile → Verify → Publish → Bind → Enforce → Inspect passes on real contracts. The Explorer spec failed in that run on a test-side number parser; after the fix it passed on its own |
| Contracts (`forge test`) | **61 / 61 pass** (5 suites), re-run 2026-12-04 |
| Type check / lint | `tsc` clean; ESLint 0 errors (8 `set-state-in-effect` warnings, rule downgraded deliberately) |

All results are **local fork** results (anvil, chain id 31337, fork of X Layer block 77,561,888). Nothing ran on mainnet.

### 5.1 Pool Explorer / end-to-end blocker: evidence and root causes (2026-12-04)

Each item was isolated with the seeded fixture (`script/SeedFixture.s.sol`), measured, and fixed. No assertion
was weakened and nothing was mocked.

| # | Symptom | Evidence | Root cause | Fix |
|---|---|---|---|---|
| 1 | Pool page hung on navigation from /publish | 100% CPU in the page; reproduced with 18/18-decimal prices | `isqrt` float seed with ±1 correction loop never converged for n ≈ 1e56 | integer Newton from 2^⌈bits/2⌉; regression test (`pool.test.ts`) |
| 2 | E2E waited forever for "rejected" after a 500 LAUNCH swap | `writeContract` returned a tx hash in 5 ms; receipt `status: reverted`, 432,467 gas; `simulateContract` for the same call → `SwapRejectedByPolicy` in 8 ms | the Swap button sent without simulating. Anvil's unlocked account broadcasts a doomed tx, it is mined and reverts, and the decoded reason is lost, so the UI state stayed "unknown" | `simulateAndSend()` simulates first and sends the simulated request; a policy rejection is shown decoded and **never broadcast** (nonce unchanged, asserted). The bare-`writeContract` behaviour is kept as a regression test |
| 3 | Bind step showed "a policy is bound to this pool, but not the one on this page" | `policyOf(0x2b95…1a16)` on the fork returned a binding from an earlier run | stale fork state: cleanup depended on `afterAll`, which does not run when a test run is killed | launcher records a clean **baseline snapshot**; fork specs revert to it *before* running (`resetFork`) |
| 4 | Mobile: Menu not clickable; page 572 px wide on a 412 px screen | Playwright: header control group "intercepts pointer events"; `scrollWidth` 572 | header row did not wrap; grids without a base column template sized to min-content | header controls wrap below `lg`; `grid-cols-1` base on responsive grids |
| 5 | Template radio "did not change its state" | controlled radio bound to the URL | `router.replace` commits asynchronously | `history.replaceState` + local pending state until `useSearchParams` catches up |
| 6 | Approve step "disabled", then not found | page snapshot: step reads **not needed** | test-helper race: it branched before the page's reads finished | helper waits for done / not needed / enabled; seed approves exactly the deploy fee so the workflow exercises approval |
| 7 | Fixture swap expected "rejected at minute 0" was allowed | pool age > 15 min | fork time follows the wall clock; a 15-min fixture window expires during a session | fixture window 7 days (`tMin` 10,080); tests warp `tMin + 1`; explicit expiry check |

An earlier hypothesis for #6 ("transient upstream read failure") was **not confirmed** and is withdrawn. The bounded
retries and visible read-error state added to the Publish page in the process are kept as general hardening.
The same change fixed a latent bug: a non-processor address now shows "not recognised" instead of failing silently.

**Infrastructure vs application latency (fork).** Warm reads take 2–18 ms. Cold reads take 0.9–4.3 s: anvil
fetches untouched state from `rpc.xlayer.tech`. Sends take 4–10 s, set by the 2 s block time plus receipt polling.
Launcher start-up takes about 4–5 min, almost all of it forge simulating scripts against the upstream RPC. RPC
calls are now bounded: 15 s timeout, 2 retries, 60–120 s receipt waits. Anvil logs to `logs\anvil.log`.

## 6. Reproduce

```powershell
cd <repo>
forge build
forge test -vv                      # full suite (~2 min; exhaustive check included)
cd app; npm test                    # TS compiler equivalence + simulator
cd ..; forge test --match-test test_p5_10 -vv   # reverse direction (reads app/test/fixtures/ts-netlists.json)
```
If the public RPC cannot serve block 77,561,888:
`$env:FORK_BLOCK = (cast block-number --rpc-url https://rpc.xlayer.tech) - 5`

## 7. Phase 6A — Scope B evidence (2026-12-04, LOCAL fork of X Layer at block 77,561,888; not mainnet)

**Official periphery** (addresses in `docs/history/MAINNET-PLAN.md` §0): code present on mainnet and on the fork, identical
bytecode; `PositionManager.poolManager()/permit2()` and every router's `poolManager()` point at the canonical
PoolManager / Permit2. Universal Router 0xDa00… accepts only the v1 single-swap layout; 2.1.1 and 2.1.2 only the v2
layout (`minHopPriceX36`); a wrong layout reverts with empty data. The app uses **2.1.2 + v2**.

**Forge** `test/TapeOutScopeB.t.sol` (11/11): real TapeOut publication, `bindAndInitialize`, Permit2, PositionManager
mint (position NFT owned by the LP, no custody), allowed/rejected swaps with balances unchanged on rejection,
Launch Guard before/after the window, 18/6-decimal tokens, exact-output measured in output units, Quoter = execution
and surfaces the policy error, slippage (V4TooLittleReceived / V4TooMuchRequested), deadlines
(TransactionDeadlinePassed / DeadlinePassed), mint cap (MaximumAmountExceeded), decrease + take + burn, direct
initialize still blocked.

**App library against the fork** `app/test/integration/uniswap.fork.test.ts` (9/9, second run; the first run had 3
HTTP timeouts on `eth_sendTransaction` and no assertion failure). Mint pulls exactly the amounts computed by the
TypeScript port; swap output equals the Quoter; rejected swap not broadcast (nonce unchanged); slippage both ways;
deadline on router and PositionManager; Launch Guard after the window; remove half within minimums, a too-high
minimum refused, remove + burn.

**Browser, injected wallet** `app/e2e/scopeb.spec.ts`: an EIP-1193 `window.ethereum` that signs every transaction
(`eth_signTransaction` by anvil's public test account #0, then `eth_sendRawTransaction`); no key in source. The
app's injected-wallet code path is exercised; there is no human confirmation dialog, so a manual run with a real
wallet extension remains to be done. Passed on the 4th run; runs 1–3 each failed at a different, later point, all
test-side (completed steps unmount and a time-advance race), with the app behaving correctly in each (verified from
the page snapshots). Timeline of the passing run (`logs/scopeb-browser-run4.log`):

| t | Event |
|---|---|
| 6 s | pool page loaded, browser wallet connected |
| 42 s | 50 LAUNCH sold: quote → ERC-20 approve → Permit2 approve → Universal Router swap; deltas from the receipt |
| 48 s | 500 LAUNCH rejected by the circuit at the quote; no swap step offered; nonce and balances unchanged |
| 97 s | full-range liquidity: 4 approvals + PositionManager mint; NFT #24886 owner = wallet, liquidity verified |
| 133 s | swap reviewed with a 1-minute deadline, 2 minutes of chain time passed, *Sign & send* → re-simulation: "Deadline passed", not broadcast (nonce unchanged) |
| 147 s | remove 100 % + burn: tokens returned, NFT gone |
| 173 s | time advanced past tMin: 500 executed, 6,000 rejected |

14 wallet-signed transactions, all status 1 (`logs/scopeb-browser-evidence.json`). Gas: ERC-20 approve ≈ 46k,
Permit2 approve ≈ 48k, PositionManager mint 340,991, remove + burn 139,345, Universal Router swap with circuit
evaluation ≈ 502k–519k.