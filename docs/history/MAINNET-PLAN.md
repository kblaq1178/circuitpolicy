# CircuitPolicy — X Layer mainnet deployment plan (Scope B)

> **Historical record.** Written during development, before the X Layer mainnet deployment of 2026-12-04, and kept
> unchanged as history. Statements such as "nothing is deployed" describe that time. The current deployment is in
> the [README](../../README.md#x-layer-mainnet-deployment) and [`deployments/mainnet/`](../../deployments/mainnet/).


**Status: plan only. Nothing has been broadcast on mainnet.** Every mainnet transaction below is signed by the
owner with their own dedicated wallet, after the owner's explicit approval at the checkpoint named. The assistant
does not hold, request or handle keys, and does not broadcast.
Deadline: **Dec 7 2026, 23:59 UTC**.

Scope B = the hook + a published Launch Guard circuit + a policy-bound pool **with real liquidity provided and
real swaps executed through Uniswap's official v4 periphery**, all from the app. Scope A (no liquidity, read-only
verification on mainnet, enforcement shown on the fork) remains the fallback.

## 0. Verified on-chain (read-only; 2026-12-04, mainnet blocks 77,597,054 – 77,599,401)

| Item | Address | Check |
|---|---|---|
| PoolManager | `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` | 24,009 B code |
| PositionManager | `0xcF1EAFC6928dC385A342E7C6491d371d2871458b` | `poolManager()` = PoolManager, `permit2()` = Permit2, `WETH9()` = WOKB |
| Universal Router 2.1.2 | `0x1cd182C94fcF42277B80DBB9060F88024809E61E` | `poolManager()` = PoolManager; v2 single-swap layout (measured) |
| V4Quoter | `0x8928074CA1b241D8Ec02815881c1Af11E8bC5219` | `poolManager()` = PoolManager |
| StateView | `0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990` | used by the app since Phase 4 |
| Permit2 | `0x000000000022D473030F116dDEE9F6B43aC78BA3` | canonical |
| Predicted hook | `0x05792e95d53a1f9f0856b8590097C96A6409E080` | **unoccupied**; init code hash `0x7fbc2566…ded8`, salt 12,433 |
| TapeOut factory | `0x1f09…0761` | UUPS proxy, impl `0x336e…ae2a`, owner Safe 3-of-5; `deployFee` 10,000,000 raw = **0.1 BEM**, `protocolFee` 0.01 BEM |
| BEM | `0x60e62Efa9405d6873C5deaBD4E6CC91c25363952` | **8 decimals** |
| WOKB | `0xe538905cf8410324e03A5A23C1c177a474D59b2b` | 18 decimals |
| USDT | `0x1E4a5963aBFD975d8c9021ce480b42188849D41d` | 6 decimals (owner to confirm this is the token they hold) |
| USDC | `0x74b7F16337b8972027F6196A17a631aC6dE26d22` | 6 decimals |

Source of the periphery addresses: Uniswap's v4 deployments page (X Layer). The bytecode at the pinned fork block
equals live mainnet. No hook, script or contract change is needed for Scope B (`test/TapeOutScopeB.t.sol`, 11/11).

## 1. Pool and policy (proposal, owner decides at checkpoint C1)

* **Pair: USDT / WOKB** (currency0 = USDT, currency1 = WOKB, by address order). Both are plain ERC-20s; the app
  does not support native-OKB pools (`address(0)`), so OKB is wrapped to WOKB first (`WOKB.deposit`).
* **Fee tier 0.30 %, tick spacing 60.** Any tier is a new pool, because the PoolKey includes our hook.
* **Initial price**: the owner enters the market price at the time. The thin Uniswap v3 WOKB/USDT 0.3 % pool read
  ≈ 81 USDT per OKB at block 77,599,401; it is **not** a reliable price source.
* **Launch Guard, demonstration-sized**: unit0 = 1 USDT, unit1 = 0.0125 WOKB (≈ 1 USDT); kEarly = 1 unit,
  tMin = 15 minutes, kLate = 5 units. Demo: 0.5 USDT allowed and 2 USDT rejected early; after 15 min 2 USDT
  allowed and 6 USDT rejected. (Gate count is shown by the Studio before publishing; ≈ 140.)
* Pool creation is **permanent**: wrong units or parameters require a different fee tier.

## 2. Asset acquisition (verified read-only, 2026-12-04, mainnet block 77,602,005)

**Official addresses** (code and metadata read on-chain; none is an ERC-1967 proxy):

| Token | Address | Name / decimals |
|---|---|---|
| BEM | `0x60e62Efa9405d6873C5deaBD4E6CC91c25363952` | "BEM", **8** (the factory's `bem()`; deployFee 10,000,000 raw = 0.1 BEM) |
| WOKB | `0xe538905cf8410324e03A5A23C1c177a474D59b2b` | "Wrapped OKB", 18 (also `WETH9()` of Uniswap's v4 PositionManager and v3 QuoterV2) |
| USDT | `0x1E4a5963aBFD975d8c9021ce480b42188849D41d` | "Tether USD", 6 |

**BEM route: Uniswap v3 BEM/WOKB 1 % pool** `0x2CcF8aa17F5DF9Fb5D51C9de12135a913fF29f7A`, created by Uniswap's
official X Layer v3 factory `0x4B2ab38DBF28D31D467aA8993f6c2585981D6804`. Pool holdings at block 77,599,401:
3,365.6 BEM and 196.9 WOKB. Spot at block 77,602,005: **0.08922 WOKB per BEM**.

**Executable quote** (Uniswap QuoterV2 `0xd1b797d92d87b688193a2b976efc8d577d204343`, verified: `factory()` = the v3
factory, `WETH9()` = WOKB; `quoteExactOutputSingle`, WOKB → BEM, fee 10000):

| BEM out | WOKB in | vs spot | Gas estimate |
|---|---|---|---|
| 0.15 | **0.0135195** | +1.02 % (1 % pool fee + ≈ 0.02 % price impact) | 87,970 |
| 0.20 | 0.0180263 | +1.02 % | 88,956 |
| 1.00 | 0.0901570 | +1.04 % | 87,970 |

**Reference price**: OKB ≈ **79.18 USD** (CoinGecko public API, same hour). The on-chain WOKB/USDT pools are too thin
to be a reference (0.01 WOKB sells for 0.674 USDT in the 0.3 % v3 pool). BEM ≈ 0.0892 × 79.18 ≈ **7.06 USD**.

**How to acquire, securely (owner, C2):**
1. Fund the dedicated wallet with OKB on X Layer (from your exchange account's X Layer withdrawal, to the new
   address only; send a small test amount first).
2. Wrap 0.14 OKB → WOKB: `WOKB.deposit()` with value 0.14 (Uniswap's interface does this automatically when you
   swap from OKB).
3. Swap in a wallet or DEX interface that routes through this pool (Uniswap's interface if it lists X Layer, or
   OKX Wallet's swap; **not verified which interfaces list this pool**): *exact output* **0.15 BEM**, paste the BEM
   address `0x60e6…3952` (do not pick by symbol), check the route is the v3 1 % pool, max input ≤ **0.0137 WOKB**
   (1 % slippage over the quote above), deadline 10 min. Verify on OKLink that the received token is `0x60e6…3952`.
4. USDT: withdraw 10 USDT to X Layer directly (exchange withdrawal), contract `0x1E4a…D41d`.

## 3. Funding (exact requirements)

Gas price 0.02 gwei = 2 × 10⁻¹¹ OKB per gas; gas figures are fork measurements. OKB = 79.18 USD (reference above).

### Irreversible spend

| Item | Gas | OKB | BEM |
|---|---|---|---|
| Hook deployment (CREATE2) | 1,402,189 | 0.000028 | — |
| BEM approve + create processor | ~0.5 M | 0.00001 | **0.1** (deployFee) |
| Approve + mint ~141 gates (0.0001 BEM/gate, our processor) | ~0.4 M | 0.000008 | **0.0141 + 0.01** protocol fee |
| Tape-out | ~2 M | 0.00004 + **0.0013** tape-out fee | — |
| bindAndInitialize | ~0.3 M | 0.000006 | — |
| WOKB wraps, 8 ERC-20/Permit2 approvals | ~0.5 M | 0.00001 | — |
| Mint position (341k), 4 swaps (≈ 510k each), remove + burn (139k) | ~2.5 M | 0.00005 | — |
| BEM purchase (v3 swap ~88k gas) | ~0.1 M | 0.000002 | — |
| BEM cost incl. 1 % pool fee | — | 0.0135 WOKB for 0.15 BEM | — |
| **Total irreversible** | **~8 M** | **≈ 0.0015 OKB** | **0.1241 BEM** (≈ 0.0112 WOKB) |

In USD: ≈ 0.12 (OKB) + ≈ 0.89 (BEM used) ≈ **1.0 USD**. Whether the per-gate price returns to the processor creator
was not verified; it is counted as spent. Spare BEM (≈ 0.026, ≈ 0.18 USD) stays in the wallet.

### Recoverable capital (at market risk while deployed)

| Item | Amount | Recovery |
|---|---|---|
| Pool liquidity | **10 USDT + 0.1263 WOKB** (≈ 20 USD at 79.18), full range | Remove + burn from the app (verified on fork); returns both tokens, adjusted by price movement |
| Demo swaps | ≤ 6 USDT round-trip | we are the only LP, so swap fees return to the position; residual is rounding |

### Wallet to fund (dedicated, fresh EOA, created by the owner)

| Asset | Amount | For |
|---|---|---|
| OKB | **0.16** | 0.1263 wrapped for liquidity, 0.0137 wrapped for BEM, ≈ 0.0015 fees, ≈ 0.018 buffer |
| USDT | **10** | liquidity |
| **Total** | **≈ 22.7 USD** | of which ≈ 1 USD irreversible |
## 4. Approval checkpoints (each needs the owner's explicit approval, then the owner signs)

| | Checkpoint | Shown before signing | Irreversible? |
|---|---|---|---|
| C0 | Fund the dedicated wallet | address (owner-created), amounts above | — |
| C1 | Pair, fee tier, price, policy parameters | Studio link, gate count, units, pool id | decision |
| C2 | Acquire BEM (WOKB→BEM, v3 1 % pool) | quote, min out | yes (swap) |
| C3 | Deploy hook | `forge script` simulation output | yes |
| C4 | Publish circuit (5 app steps) | each step's review panel | yes |
| C5 | Bind + create pool | review panel, pool id | yes, permanent |
| C6 | Provide liquidity | estimate, maximum amounts, approvals | recoverable |
| C7 | Demo swaps (allowed, rejected-at-quote, after 15 min) | quote, min out, deadline | small |
| C8 | Remove liquidity (end of demo, or keep for judges) | min amounts | recovers capital |
| C9 | Host the release build publicly (`docs/deployment/RELEASE.md`) | the built site checked locally in mainnet mode | publishing |

## 5. Procedure

Every step is first rehearsed on the local fork (`scripts\local-fork.ps1`).

1. **Dry run** (no transaction): `forge script script/DeployMainnet.s.sol --rpc-url xlayer --sender <OPERATOR>`.
2. **C3 deploy hook**: `$env:CONFIRM_MAINNET_DEPLOY = "I_APPROVE"`, then the same with `--broadcast --ledger`
   (or `--account <keystore>`); remove the variable afterwards. Verify `cast code` hash and `POOL_MANAGER()`.
3. **App for mainnet**: release build per `docs/deployment/RELEASE.md` §3 (`NEXT_PUBLIC_RELEASE=mainnet`, hook address, writes
   enabled). After C5, add the pool to `NEXT_PUBLIC_MAINNET_POOLS` and rebuild: the public RPC serves only
   100-block log ranges, so mainnet pages do not discover pools from events.
4. **C4 / C5** in Publish & Bind (browser wallet on chain 196): approve factory, create processor, approve gates,
   mint gates, tape out; then bind + create the pool. The page must show *byte-identical* and *Binding verified*.
5. **C6** Pool page → Liquidity: full range, amount 10 USDT; approvals (exact amounts, 30-minute Permit2 expiry),
   mint; the page verifies the NFT owner and liquidity.
6. **C7** Pool page → Trade: quote 0.5 USDT (allowed) → approvals → swap; quote 2 USDT → *Rejected by the pool's
   policy*, no transaction; after 15 minutes, quote and swap 2 USDT; quote 6 USDT → rejected.
7. **Verify independently**: Inspector (byte-identical netlist), Simulator `eval`, OKLink links on every receipt,
   `cast call <hook> "policyOf(bytes32)"`. Record addresses and tx hashes in `deployments/mainnet.json`.
8. **C8** remove liquidity (or leave it for the judging period and remove afterwards).

## 6. Risks and limitations

* **Injected-wallet path**: verified on the fork with an EIP-1193 provider that signs raw transactions
  (`app/e2e/scopeb.spec.ts`), not yet with a human-operated wallet. Rehearse once with OKX Wallet / MetaMask /
  Rabby pointed at the fork (chain 31337) before C4.
* **No audit.** The hook holds no funds and has no admin, but a faulty policy can block or allow swaps wrongly.
  Keep liquidity at demonstration size; say "unaudited" in the submission.
* **Public pool**: anyone can trade against our liquidity (within the policy). We will not solicit liquidity or
  trading. Price can move against the position; the capital at risk is ≈ $20.
* TapeOut factory is upgradeable by its 3-of-5 Safe; `isCPU` is trusted at bind time only.
* Pool discovery on mainnet reads events from the pool's creation block (no indexer).
* Native-OKB pools are not supported by the app (use WOKB).

## 7. Schedule

| When (UTC) | What | Who |
|---|---|---|
| Dec 4 (done) | Scope B built and verified on the fork | assistant |
| Dec 5 morning | Human wallet rehearsal on the fork; C0–C2 (fund, decide, buy BEM) | owner |
| Dec 5 afternoon | C3–C5 (hook, circuit, pool) | owner, assistant verifies read-only |
| Dec 5 evening | C6–C7 (liquidity, demo swaps), record video, docs with tx hashes | owner + assistant |
| Dec 6 | Buffer; fix anything found; optional C8 | — |
| Dec 7, by 12:00 | Code freeze; submit before 23:59 | owner |

Fallback: if anything in C3–C7 fails irrecoverably, submit Scope A (fork demo + whatever is live), stated as such.

## 8. Rollback

* The hook cannot be changed. A bug means a new hook at a new address (new init code → new salt) and new pools.
* Liquidity is always removable by the NFT owner through the PositionManager (verified on the fork), from the app or
  with `cast send` (`modifyLiquidities` with DECREASE_LIQUIDITY + BURN_POSITION + TAKE_PAIR).
* Every app transaction is simulated at review and again just before signing; a reverting call is not sent.
