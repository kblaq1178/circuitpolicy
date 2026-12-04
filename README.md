# CircuitPolicy

Per-pool trading policies for Uniswap v4 on X Layer, enforced by a TapeOut circuit.

You choose a policy template and its parameters. CircuitPolicy compiles the policy to a NAND netlist and publishes it permanently as a TapeOut circuit. One reusable hook, `TapeOutPolicyHook`, then evaluates that circuit by `STATICCALL` before every swap in the bound pool. Anyone can read the circuit back from the chain and check that it matches the stated policy by recompiling it byte for byte.

> **Status.** Unaudited research software built for a hackathon; no independent security audit has been done.
> The hook, one policy circuit and one bound pool are **deployed on X Layer mainnet**. The mainnet pool is
> intentionally **empty**: no liquidity has been added and no swap has run on mainnet. Liquidity and swap
> enforcement were tested end to end on a **local fork** of X Layer, against the real TapeOut factory and the real
> Uniswap v4 PoolManager.

## X Layer mainnet deployment

All on X Layer mainnet (chain id 196), sent from the owner's wallet on 2026-12-04 and verified read-only afterwards.
Full records: [`deployments/mainnet/`](deployments/mainnet/).

| | Value | Transaction |
|---|---|---|
| Hook (`TapeOutPolicyHook`) | [`0x05792e95d53a1f9f0856b8590097C96A6409E080`](https://www.oklink.com/x-layer/address/0x05792e95d53a1f9f0856b8590097C96A6409E080) | [`0xbf1465de…b36b`](https://www.oklink.com/x-layer/tx/0xbf1465ded871f11ed894db12c056b9cc8560c8c4ad9b61a78615b025c126b36b), block 77,626,659, via the CREATE2 deployer (salt 12433) |
| Source verification | Sourcify **exact match** ([lookup](https://sourcify.dev/server/v2/contract/196/0x05792e95d53a1f9f0856b8590097C96A6409E080)); OKLink pending | — |
| TapeOut processor | [`0xbDc0449eeEc58b4B3eA4Cc29BF1D2e232187Fbef`](https://www.oklink.com/x-layer/address/0xbDc0449eeEc58b4B3eA4Cc29BF1D2e232187Fbef) (recognised by the TapeOut factory) | [`0xa6ffa211…37d2`](https://www.oklink.com/x-layer/tx/0xa6ffa211b9a27cb5d128d1c1362d3cf5ccbad72adf5ee999030d7609f26337d2) |
| Circuit | ID **1**: Launch Guard, ≤ 100 units for the first 15 minutes, then ≤ 5,000; 141 NAND gates, 34 inputs, 1 output; netlist keccak `0x1a6a63b8…e3b898` | tape-out [`0xc15c6dd4…127b`](https://www.oklink.com/x-layer/tx/0xc15c6dd4e75b860c4f8ea50ba9f1feab04947e767e74dfb64269eda44e5d127b) |
| Pool | USDT / WOKB, 0.3 % fee, tick spacing 60; id `0xfe406f04…864870a`; liquidity **0** | — |
| Policy binding | `bindAndInitialize`: pool created and bound to processor `0xbDc0…Fbef`, circuit 1, in one call; permanent (`policyOf` verified) | [`0xcff5e2a3…184f`](https://www.oklink.com/x-layer/tx/0xcff5e2a3423672a9947db7bd513641a6cd12efe52573b9382cf7cee542b0184f), block 77,630,475 |

The deployed runtime bytecode matches the local build outside its five immutable slots, and the on-chain netlist is byte-identical to the app's compilation of the same parameters. Anyone can check the circuit with the Circuit Inspector or with `cast call 0xbDc0449eeEc58b4B3eA4Cc29BF1D2e232187Fbef "netlist(uint256)" 1`.

### What ran where

| | X Layer mainnet | Local fork (chain id 31337) |
|---|---|---|
| Hook deployment, circuit publication, pool creation and binding | **done** (above) | done, repeatedly, in tests and the demo |
| Liquidity (add, remove) | not done: the pool is empty by decision | tested end to end (`app/e2e/scopeb.spec.ts`) |
| Swaps allowed and rejected by the policy | not done | tested end to end, including the launch-window time switch |
| Source verification | Sourcify exact match | — |

The local fork's addresses and transactions are never mainnet activity, and the app labels them **local** everywhere.

## What is in the repository

| Path | Contents |
|---|---|
| `src/` | Solidity: `TapeOutPolicyHook` (the hook), `TapeOutEval` (bounded STATICCALL evaluation), `PolicyInput` (swap encoding) and earlier prototype hooks |
| `test/` | Foundry tests (unit, hardening, and fork tests against X Layer state) |
| `script/` | `DeployLocal` / `SeedFixture` (local fork), `DeployMainnet` (simulation unless explicitly approved), `HookAddress` (CREATE2 salt mining) |
| `scripts/` | PowerShell: `local-fork.ps1` (start and seed a local fork), `install-deps.ps1` (pinned Solidity dependencies), `fund-review-wallet.ps1` (local fork only), `step2-buy-bem.ps1` (read-only builder for the BEM purchase used at deployment) |
| `app/` | Next.js web app: Policy Studio, Simulator, Circuit Inspector, Publish & Bind, Pools ([`app/README.md`](app/README.md)) |
| `deployments/` | `mainnet/`: the mainnet deployment records; `local.json` and `fixture.json`: local fork data |
| `docs/` | Deployment and release guides, review guide, verification records, checkpoints, development history, screenshots ([index](#documentation)) |

## How it works

1. **Configure.** Pick a template (Size Cap, Directional Cap or Launch Guard) and set limits in token units.
2. **Compile.** The policy becomes a NAND netlist; Launch Guard at 100 / 15 min / 5,000 is 141 gates. The TypeScript compiler in the app and the Solidity reference compiler produce identical bytes.
3. **Publish.** The netlist is minted and taped out as a TapeOut circuit, which makes it immutable.
4. **Bind.** `bindAndInitialize` checks the processor with the TapeOut factory, test-evaluates the circuit, records the binding and creates the pool in one call. A pool can't be created around the hook any other way.
5. **Enforce.** On every swap the hook encodes the swap, calls the circuit by `STATICCALL` under a gas bound and reverts unless the circuit allows the swap. Any failure rejects the swap (fail-closed).
6. **Inspect.** Anyone can read a processor's circuit, recover the template and parameters, and verify them by recompiling.

The hook has no owner, no admin functions and no upgrade path. It calls only processors the TapeOut factory recognises.

## Quick start (Windows, PowerShell)

Requirements: Foundry 1.10+, Node.js 20.9+, Git.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-deps.ps1
forge build
forge test
```

Run the local demo. It starts an anvil fork with LOCAL chain id 31337, deploys a local copy of the hook and seeds a demo pool:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\local-fork.ps1
```

In a second terminal:

```powershell
cd app
npm install
npm run dev
```

Open http://localhost:3000. Everything on the local fork is labelled **local** in the app; it is never mainnet activity. This is where liquidity and swaps can be tried.

## Public (mainnet, read-only) build

```powershell
cd app
$env:NEXT_PUBLIC_RELEASE = "mainnet"
$env:NEXT_PUBLIC_MAINNET_HOOK = "0x05792e95d53a1f9f0856b8590097C96A6409E080"
$env:NEXT_PUBLIC_MAINNET_POOLS = '[{"currency0":"0x1E4a5963aBFD975d8c9021ce480b42188849D41d","currency1":"0xe538905cf8410324e03A5A23C1c177a474D59b2b","fee":3000,"tickSpacing":60,"block":77630475}]'
npm run build
npm run start
```

This build reads X Layer mainnet only. Policy Studio, compilation, simulation, circuit inspection and live on-chain verification work; every transaction is disabled, and the empty pool shows *Verified policy, no liquidity* instead of trading forms. See [`docs/deployment/RELEASE.md`](docs/deployment/RELEASE.md) for the build variables and Vercel hosting.

## Documentation

| Document | Contents |
|---|---|
| [`docs/deployment/DEPLOY-HOOK.md`](docs/deployment/DEPLOY-HOOK.md) | How the mainnet hook transaction was prepared, verified, sent and source-verified |
| [`docs/deployment/RELEASE.md`](docs/deployment/RELEASE.md) | Release-mode builds, source verification, Vercel hosting |
| [`docs/deployment/DEPLOYMENT.md`](docs/deployment/DEPLOYMENT.md) | Local fork environment, mainnet requirements and costs |
| [`docs/guides/REVIEW-GUIDE.md`](docs/guides/REVIEW-GUIDE.md) | How to review the demo on a local fork |
| [`docs/verification/`](docs/verification/) | Phase 4A and 4B verification records (local fork evidence) |
| [`docs/checkpoints/`](docs/checkpoints/) | Release checkpoints and the pinned-dependency hashes used by `install-deps.ps1` |
| [`docs/history/`](docs/history/) | Development history: final report, mainnet plan, phase run notes, design passes |
| [`docs/screenshots/`](docs/screenshots/) | UI screenshots from the design passes |

## AI use

This project was developed with AI assistance (Claude, by Anthropic, through Claude Code). Commits it co-authored carry a `Co-Authored-By` trailer. Every mainnet transaction was approved in advance and signed by the owner in their own wallet; the assistant never held or requested keys. Local AI-tool configuration is not part of the published repository.

## Licence

[MIT](LICENSE). The Solidity dependencies are installed separately by `scripts\install-deps.ps1` and keep their own licences. The hook imports only MIT-licensed interfaces, types and libraries from `v4-core`.
