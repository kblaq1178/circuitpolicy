# Phase 4B: run instructions (local fork only)

> **Historical record.** Written during development, before the X Layer mainnet deployment of 2026-12-04, and kept
> unchanged as history. Statements such as "nothing is deployed" describe that time. The current deployment is in
> the [README](../../README.md#x-layer-mainnet-deployment) and [`deployments/mainnet/`](../../deployments/mainnet/).


Nothing here broadcasts a transaction or deploys to mainnet. BEM and OKB used for processor creation
and tape-out are created with Foundry's `deal` on the local fork.

## 1. Copy files into <repo> (overwrite when asked)
- foundry.toml (adds gas_limit for the exhaustive circuit test, and [fuzz] runs)
- src\TapeOutEval.sol, src\PolicyInput.sol (new)
- src\TapeOutDecisionAdapter.sol, src\TapeOutGateHook.sol, src\ConfigurableSizeCapHook.sol (hardened)
- src\TapeOutPolicyHook.sol (new)
- test\TapeOutHardening.t.sol, test\TapeOutPolicyHook.t.sol (new)
- test\utils\PolicyCircuitCompiler.sol (new), test\utils\MockProcessor.sol (one mode added at the end)
- test\TapeOutV4Hook.t.sol and test\utils\TestToken.sol are unchanged copies
- Keep your existing test\TapeOutStaticcall.t.sol

## 2. Record dependency versions
```powershell
git -C lib\v4-core rev-parse HEAD
git -C lib\forge-std rev-parse HEAD
forge --version
```

## 3. Build and run (baseline first)
```powershell
forge build
forge test --match-path test/TapeOutStaticcall.t.sol -vv      # must stay 9/9
forge test --match-path test/TapeOutV4Hook.t.sol -vv          # must stay 14/14
forge test --match-path test/TapeOutHardening.t.sol -vv
forge test --match-path test/TapeOutPolicyHook.t.sol -vv
```
`test_03_sizeLeExhaustive` evaluates the circuit 65,536 times on the fork; expect it to take a few minutes.
If it is too slow, run everything else first:
`forge test --match-path test/TapeOutPolicyHook.t.sol --no-match-test sizeLeExhaustive -vv`

Paste the complete output of all four runs, including console logs (gas, gate counts, costs).

## What the new tests establish
| Test | Requirement |
|---|---|
| Hardening: roundingClosesSubUnitGap, fuzz equivalence (256 runs) | Ceil rounding; TapeOut hook == Solidity benchmark == spec for any amount, direction, exact-in/out |
| Hardening: exactOutput, int256Min, saturation, constructor checks | Exact-output semantics; casting safety; no truncation; zero-address checks |
| Hardening: returnBombBounded | 200 KB return rejected without copying; caller gas bounded |
| Hardening: benchmarkEvents | Ownership/cap events on the benchmark |
| Policy 01 | Hook genuinely deployed through the CREATE2 deployer 0x4e59…956C at a mined address with correct flags |
| Policy 02 | Our own processor created on the live factory; three circuits taped out; on-chain netlists byte-identical to the compiled templates |
| Policy 03-06 | Circuits match their reference semantics: exhaustive (size cap), fuzz (direction/exact-in, launch guard), boundaries |
| Policy 07-10 | Real swaps: three pools, ONE hook, three different circuits enforced, balances preserved on rejection, per-pool isolation |
| Policy 11-12 | Binding security: non-TapeOut processor, multi-output circuit, zero units, rebinding, non-binder initialize, unbound pool, direct hook calls, absence of setters |
| Policy 13-14 | Swap gas with compact circuits; real publication costs (BEM for processor + transistors, OKB tape-out fee) |

## Known residual risks (not fixed, documented)
- **Front-running bind:** anyone can bind a policy to a pool key first; they then become the only one able to
  initialize that key. Effect is griefing (pick another fee/tick spacing), not loss of funds.
- **Factory trust:** `isCPU` is answered by an upgradeable factory controlled by a 3-of-5 Safe.
- **Policy units:** the binder chooses unit0/unit1; a wrong unit produces a wrong but publicly visible policy.
- **No external audit:** required before any real funds.
