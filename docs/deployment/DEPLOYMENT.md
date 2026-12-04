# CircuitPolicy — deployment guide

**Status: the hook is deployed on X Layer mainnet** (2026-12-04, `0x05792e95d53a1f9f0856b8590097C96A6409E080`, record in
[`deployments/mainnet/hook.json`](../../deployments/mainnet/hook.json)). It was sent from the owner's browser wallet through the
CREATE2 deployer, as described in [`DEPLOY-HOOK.md`](DEPLOY-HOOK.md); §4 below is the equivalent Foundry procedure, kept for
reference. §1 is the local fork environment, where all liquidity and swap testing ran. The §2–3 checks and estimates were
made before the deployment. The scripts refuse to broadcast to mainnet without the owner's explicit approval.

## 1. Local demo environment (safe; local only)

```powershell
cd <repo>
powershell -ExecutionPolicy Bypass -File scripts\local-fork.ps1
```
In a second terminal:
```powershell
cd <repo>\app
npm run dev
```
Open http://localhost:3000, choose **Connect → Local fork test account**.

`local-fork.ps1` starts `anvil` forking X Layer at block 77,561,888 with **local chain id 31337** (so a browser
wallet can never confuse it with mainnet, chain 196). It then:
1. gives anvil account #0 1,000 local OKB (`anvil_setBalance`);
2. runs `script/DeployLocal.s.sol` with `--unlocked` (no private key anywhere): hook via the real CREATE2 deployer,
   two demo tokens (`LAUNCH`, 18 dec; `dUSD`, 6 dec), and v4-core's **test** routers (`PoolSwapTest`, `PoolModifyLiquidityTest`);
3. writes `deployments/local.json` and `app/public/deployments/local.json`;
4. gives account #0 10,000 local BEM (`anvil_setStorageAt` on the slot found with forge's `stdstore`);
5. seeds the **Pool Explorer fixture** with `script/SeedFixture.s.sol`. A Launch Guard circuit (100 → 5,000 units
   after 15 min) is published through the real TapeOut factory, bound to LAUNCH/dUSD at the **1% tier** (price
   0.05 dUSD, liquidity added). Output: `deployments/fixture.json`. The Publish page defaults to 0.30%, so the
   fixture and the demo workflow never share a pool;
6. records a **clean baseline snapshot** in `deployments/fork-baseline.json`. Fork tests revert to it *before*
   they run, so an interrupted run cannot leave state (such as an already-bound pool) that breaks the next one;
7. writes anvil's own output to `logs\anvil.log` / `logs\anvil.err.log`.

Startup takes about 5 minutes. Almost all of that is forge simulating each script against the upstream X Layer
RPC (`rpc.xlayer.tech`), which is infrastructure latency, not app latency. Restart only if anvil stops: the
baseline makes restarts between test runs unnecessary.

Override the fork block with `-ForkBlock <n>` or `$env:FORK_BLOCK`.

## 2. Verified mainnet requirements (read-only checks, 2026-12-03)

| Requirement | Value | How verified |
|---|---|---|
| Uniswap v4 PoolManager | `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32` | Uniswap deployments page; code present; fork tests use the real contract |
| `noSelfCall` on `beforeInitialize` | present in v4-core at the pinned commit; behaviour confirmed against the deployed PoolManager on the fork (PolicyHook tests 11, 15–17) | tests |
| CREATE2 deployer | `0x4e59b44847b379578588920cA78FbF26c0B4956C`, 69 bytes of code | `DeployMainnet.s.sol` pre-flight |
| Hook permission bits | `BEFORE_INITIALIZE (1<<13) \| BEFORE_SWAP (1<<7)`; mined salt **12433** → **`0x05792e95d53a1f9f0856b8590097C96A6409E080`** (deterministic: same on mainnet and fork) | script checks `Hooks.isValidHookAddress` |
| Predicted address unoccupied on mainnet | yes (at simulation time) | pre-flight `code.length == 0` |
| Init code | 4,734 bytes, keccak `0x7fbc25667297ac763895db547007441da71aa01796e86af9f61353ee7ac6ded8` | script log |
| TapeOut factory | `0x1f09DAeFA827f02CBb40967cc91b259763760761`, owner Safe `0xB3D8…3138` (3/5), upgradeable | Staticcall test_09 |
| Circuit publication | `tapeout(netlist, nIn, 1)` on a processor you can tape out on, paying `TAPEOUT_FEE` (0.0013 OKB) and burning one NAND gate per gate | PolicyHook test_14, e2e |
| Gate acquisition | `transistors.mint(0, n)`: n × the processor's mint price + 0.01 BEM protocol fee, in BEM | test_14 |
| Pool initialization | only through `hook.bindAndInitialize(key, sqrtPriceX96, processor, circuitId, unit0, unit1)` | test_15 |

## 3. Live cost estimate (before approval)

| Item | Amount | Notes |
|---|---|---|
| Hook deployment | **1,402,189 gas** (forge simulation against mainnet state) | at the observed 0.02 gwei base fee ≈ 0.000028 OKB; at forge's 0.04 gwei max fee ≈ 0.000056 OKB. At $85.60/OKB: **$0.0024–$0.0048** |
| Processor creation | 0.1 BEM | factory `deployFee()`, read live |
| Gates for the demo Launch Guard (141 gates) | 141 × mint price + 0.01 BEM; at 0.0001 BEM/gate = **0.0241 BEM** | the mint price is set by whoever creates the processor |
| Circuit publication | **0.0013 OKB** per circuit (≈ $0.11) | `TAPEOUT_FEE`, read live |
| `bindAndInitialize` | ≤ 437,162 gas (PolicyHook test_18 total for a 42-gate circuit, incl. test overhead and one circuit evaluation); larger circuits cost more | ≈ 0.000009 OKB |
| Swaps through the 42-gate size cap | 261,525 gas ≈ $0.00045 each | fork measurement |

**Not checked:** the BEM market price (not looked up; BEM costs are listed in BEM only). Total OKB for
hook + one circuit + binding is below 0.002 OKB.

## 4. Mainnet deployment procedure (only after explicit approval)

```powershell
# 1. Simulate (no transaction):
forge script script/DeployMainnet.s.sol --rpc-url xlayer
# 2. Only after the owner approves in writing, with the operator's own signer (hardware wallet recommended):
$env:CONFIRM_MAINNET_DEPLOY = "I_APPROVE"
forge script script/DeployMainnet.s.sol --rpc-url xlayer --broadcast --ledger --sender <operator address>
```
Then:
* Verify the contract source on OKLink: `forge verify-contract 0x05792e95d53a1f9f0856b8590097C96A6409E080 src/TapeOutPolicyHook.sol:TapeOutPolicyHook --chain 196 --compiler-version 0.8.26 --via-ir --num-of-optimizations 200 --constructor-args $(cast abi-encode "constructor(address,address)" 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32 0x1f09DAeFA827f02CBb40967cc91b259763760761)` plus OKLink's verifier URL/API key (confirm the current OKLink verification endpoint before use; not tested here).
* Set `NEXT_PUBLIC_MAINNET_HOOK=0x05792e95d53a1f9f0856b8590097C96A6409E080` for the app. Mainnet transactions in the
  app additionally require `NEXT_PUBLIC_ENABLE_MAINNET_WRITES=true`.

## 5. Frontend deployment

* Next.js 16 app in `app/`. `npm run build && npm start`, or any Next.js host (Vercel etc.).
* Environment variables: `NEXT_PUBLIC_MAINNET_HOOK` (unset = no mainnet hook), `NEXT_PUBLIC_ENABLE_MAINNET_WRITES`
  (default off), `NEXT_PUBLIC_LOCAL_RPC` (default `http://127.0.0.1:8545`).
* Mainnet reads go directly from the browser to `https://rpc.xlayer.tech` (CORS verified; `xlayerrpc.okx.com` refused browser CORS).
* A hosted build serves `public/deployments/local.json` only if present; for a public demo, remove it or the local-fork options will appear (they only work against a local node).
* No server-side secrets; no backend.

## 6. Not yet done for production

* External audit. * A production liquidity/swap path through PositionManager and Universal Router (the demo uses
v4-core test routers on the fork only). * A decision on who operates the TapeOut processor for customers.
