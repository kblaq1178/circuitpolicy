# CircuitPolicy web app

Next.js 16 (App Router, Turbopack), React 19, viem 2, Tailwind 4. It configures, compiles, verifies, publishes,
binds, enforces and inspects TapeOut trading policies for the CircuitPolicy Uniswap v4 hook.

**Network status.** The hook is deployed on **X Layer mainnet** at `0x05792e95d53a1f9f0856b8590097C96A6409E080`, with one
bound, empty USDT/WOKB pool ([`../deployments/mainnet/`](../deployments/mainnet/)). The default build also runs against a
**local anvil fork** (chain id 31337), where every liquidity and swap flow is tested; the app labels local state everywhere
("LOCAL FORK" banner and `local` badges). On mainnet the public build is read-only: it reads and verifies the hook,
circuits and pools, and transactions stay disabled unless `NEXT_PUBLIC_ENABLE_MAINNET_WRITES` is set.

## Pages

| Route | What it does |
|---|---|
| `/` | Product overview |
| `/studio` | **Policy Studio**: choose a template (Size Cap, Directional Cap, Launch Guard), set the parameters and token units, compile to a NAND netlist (TS compiler, byte-identical to the Solidity compiler), view the circuit |
| `/simulate` | **Policy Simulator**: evaluate a swap locally against the compiled circuit, with an explanation of each check; optional live `eval` on a published circuit |
| `/inspect` | **Circuit Inspector**: read any TapeOut processor/circuit, recover the template and its parameters, and prove it by recompiling and comparing bytes |
| `/publish` | **Publish & Bind**: approve → create processor → mint gates → tape out → `bindAndInitialize` (bind + pool creation in ONE call) → add liquidity. Each step shows the exact call, spend and gas before signing |
| `/explorer` | **Pools**: every pool bound through the hook (from events). `?pool=<id>` shows the binding, the verified circuit, pool state, **Trade** (Quoter quote with the policy verdict, Permit2 approvals, swap through Universal Router 2.1.2, slippage and deadline, receipt deltas; on the local fork only, advance time) and **Liquidity** (full or custom range, estimate, approvals, mint through the official PositionManager to your wallet, your positions, remove/burn) |

Policy configuration lives in the URL, so any configured policy can be shared as a link.

## Run the local demo

```powershell
cd <repo>
powershell -ExecutionPolicy Bypass -File scripts\local-fork.ps1
```
Wait for `LOCAL FORK READY (not mainnet)` (about 5 minutes). Then, in a second terminal:
```powershell
cd <repo>\app
npm install
npm run dev
```
Open http://localhost:3000 and choose **Connect → Local fork test account**. That is anvil's public account #0,
unlocked inside anvil; the app never sees or stores a private key.

## Tests

| Command | Needs | What |
|---|---|---|
| `npm test` | nothing | 46 unit tests: TS↔Solidity compiler equivalence, policy validation, input encoding, parameter recovery, pool math (`isqrt`, sqrtPriceX96), bounded retry, Uniswap v4 math ports (TickMath, liquidity amounts, checked against forge vectors) and calldata |
| `npm run test:fork` | fork | Pool Explorer data path against the seeded fixture, with per-call timings: binding, circuit, recognition, pool state, allowed and rejected swaps, time travel, and a regression test proving the page never broadcasts a policy-rejected swap |
| `npx vitest run --config vitest.fork.config.mts test/integration/uniswap.fork.test.ts` | fork | Scope B against the official periphery: mint (exact amounts), allowed swap = quote, rejected swap not broadcast, slippage (exact in and out), deadlines, Launch Guard after the window, remove + burn |
| `npx playwright test e2e/scopeb.spec.ts --project=desktop` | fork, build | Scope B in the browser through an injected EIP-1193 wallet that signs raw transactions; writes `logs/scopeb-browser-evidence.json` |
| `npx playwright test e2e/explorer.spec.ts --project=desktop` | fork, build | Pool Explorer in the browser against the fixture pool |
| `npx playwright test e2e/ui.spec.ts e2e/responsive.spec.ts` | build (fork for 2 tests) | validation, simulator, network and wallet states, simulation-refused binding, live mainnet circuit read, no horizontal overflow (desktop + Pixel 7), mobile menu |
| `npx playwright test e2e/workflow.spec.ts --project=desktop` | fork, build | the full demo: Configure → Compile → Verify → Publish → Bind → Enforce → Inspect |
| `npm run typecheck`, `npm run lint` | — | static checks |

Build before Playwright runs: `npm run build`. `npm run test:e2e` builds, then runs all specs. Playwright starts
`next start -p 3100` itself. Fork specs reset the fork to the clean baseline before they run. They skip when the
fork is down.

## Known limitations

* A wallet that is an EIP-7702-delegated EOA without an `onERC1155Received` handler cannot receive TapeOut gate
  mints (ERC-1155), so the *Mint gates* step reverts for it. On X Layer mainnet, anvil's public account #0 is such
  an account; the local launcher clears its code on the fork. Use a plain EOA or a contract wallet that accepts
  ERC-1155.
* Pools whose currency is native OKB (`address(0)`) are not supported for liquidity or trading in the app; use WOKB.
* Position discovery reads PositionManager `Transfer` events to your wallet from the pool's creation block; a
  position id can also be entered manually.
* Only the three templates are supported. The app is not a general circuit compiler, by design.
* Pool discovery reads events from the fork block onward (local). On mainnet the list comes from `NEXT_PUBLIC_MAINNET_POOLS`; any bound pool also opens by id, located through the binding's creation time. No indexer is built.
