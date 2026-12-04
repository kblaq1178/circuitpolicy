# CircuitPolicy

Per-pool trading policies for Uniswap v4 on X Layer, enforced by a TapeOut circuit.

You choose a policy template and its parameters. CircuitPolicy compiles the policy to a NAND netlist and publishes it permanently as a TapeOut circuit. One reusable hook, `TapeOutPolicyHook`, then evaluates that circuit by `STATICCALL` before every swap in the bound pool. Anyone can read the circuit back from the chain and check that it matches the stated policy by recompiling it byte for byte.

> **Status.** Unaudited research software built for a hackathon. The full workflow is verified end to end on a **local fork** of X Layer, against the real TapeOut factory and the real Uniswap v4 PoolManager. The mainnet deployment is prepared but **not yet broadcast**; see [`docs/DEPLOY-HOOK.md`](docs/DEPLOY-HOOK.md). No independent security audit has been done.

## What is in the repository

| Path | Contents |
|---|---|
| `src/` | Solidity: `TapeOutPolicyHook` (the hook), `TapeOutEval` (bounded STATICCALL evaluation), `PolicyInput` (swap encoding) and earlier prototype hooks |
| `test/` | Foundry tests (unit, hardening, and fork tests against X Layer state) |
| `script/` | `DeployLocal` / `SeedFixture` (local fork), `DeployMainnet` (simulation unless explicitly approved), `HookAddress` (CREATE2 salt mining) |
| `scripts/` | PowerShell: `local-fork.ps1` (start and seed a local fork), `install-deps.ps1` (pinned Solidity dependencies), `fund-review-wallet.ps1` (local fork only) |
| `app/` | Next.js web app: Policy Studio, Simulator, Circuit Inspector, Publish & Bind, Pools ([`app/README.md`](app/README.md)) |
| `deployments/` | Local fixture data and the prepared mainnet hook transaction |
| `docs/` | Deployment guide, design notes and screenshots |

## How it works

1. **Configure.** Pick a template (Size Cap, Directional Cap or Launch Guard) and set limits in token units.
2. **Compile.** The policy becomes a NAND netlist; Launch Guard at 100 / 15 min / 5,000 is 141 gates. The TypeScript compiler in the app and the Solidity reference compiler produce identical bytes.
3. **Publish.** The netlist is minted and taped out as a TapeOut circuit, which makes it immutable.
4. **Bind.** `bindAndInitialize` checks the processor with the TapeOut factory, test-evaluates the circuit, records the binding and creates the pool in one call. A pool can't be created around the hook any other way.
5. **Enforce.** On every swap the hook encodes the swap, calls the circuit by `STATICCALL` under a gas bound and reverts unless the circuit allows the swap. Any failure rejects the swap (fail-closed).
6. **Inspect.** Anyone can read a processor's circuit, recover the template and parameters, and verify them by recompiling.

The hook has no owner, no admin functions and no upgrade path. It calls only processors the TapeOut factory recognises.

## Quick start (Windows, PowerShell)

Requirements: Foundry 1.10+, Node.js 20+, Git.

```powershell
powershell -ExecutionPolicy Bypass -File scripts\install-deps.ps1
forge build
forge test
```

Run the local demo. It starts an anvil fork with LOCAL chain id 31337, deploys the hook and seeds a demo pool:

```powershell
powershell -ExecutionPolicy Bypass -File scripts\local-fork.ps1
```

In a second terminal:

```powershell
cd app
npm install
npm run dev
```

Open http://localhost:3000. Everything on the local fork is labelled **local** in the app; it is never mainnet activity.

## Public (mainnet, read-only) build

```powershell
cd app
$env:NEXT_PUBLIC_RELEASE = "mainnet"
npm run build
npm run start
```

This build reads X Layer mainnet only. Policy Studio, compilation, simulation, circuit inspection and live on-chain verification work. Every transaction is disabled. See [`RELEASE.md`](RELEASE.md) for all the build variables.

## Further reading

- [`docs/DEPLOY-HOOK.md`](docs/DEPLOY-HOOK.md): the prepared mainnet hook transaction and how it was verified
- [`RELEASE.md`](RELEASE.md): release-mode builds, source verification, hosting
- [`MAINNET-PLAN.md`](MAINNET-PLAN.md): deployment checkpoints and costs
- [`FINAL-REPORT.md`](FINAL-REPORT.md): scope, test results and limitations
- [`REVIEW-GUIDE.md`](REVIEW-GUIDE.md): how to review the demo

## Licence

[MIT](LICENSE). The Solidity dependencies are installed separately by `scripts\install-deps.ps1` and keep their own licences. The hook imports only MIT-licensed interfaces, types and libraries from `v4-core`.
