# Phase 4A: TapeOut x Uniswap v4 hook (local fork only)

> **Historical record.** Written during development, before the X Layer mainnet deployment of 2026-12-04, and kept
> unchanged as history. Statements such as "nothing is deployed" describe that time. The current deployment is in
> the [README](../../README.md#x-layer-mainnet-deployment) and [`deployments/mainnet/`](../../deployments/mainnet/).


No transactions, no mainnet deployment, no keys. Test tokens are local; the PoolManager and the
TapeOut processor are the real X Layer contracts, read through a pinned fork.

## Verified addresses (X Layer, chain 196, block 77,561,888)

| Contract | Address | Evidence |
|---|---|---|
| Uniswap v4 PoolManager | 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32 | Uniswap deployments page; 24,009 bytes of code on-chain |
| TapeGate processor | 0xB57A16b229594393D6aed95FD3279442c470De8d | TapeGate README; Phase 3/4 eval calls |
| Circuit 1 `size_le` | value bits 0-15, cap bits 16-31, LSB-first; returns 0x01 if value <= cap | TapeGate EVAL-ABI.md + 11 live probes |

## 1. Add files to the existing project (keeps the 9 passing tests)

Place these files in <repo>:
- foundry.toml (replaces yours; adds the v4-core remapping)
- src\TapeOutDecisionAdapter.sol, src\TapeOutGateHook.sol, src\ConfigurableSizeCapHook.sol
- test\TapeOutV4Hook.t.sol, test\utils\TestToken.sol, test\utils\MockProcessor.sol

## 2. Install Uniswap v4-core and record the exact commit

```powershell
cd <repo>
git clone https://github.com/Uniswap/v4-core lib\v4-core
git -C lib\v4-core rev-parse HEAD        # paste this commit hash back
Test-Path lib\v4-core\src\test\PoolSwapTest.sol   # must be True
```

## 3. Build and run

```powershell
forge build
forge test --match-path test/TapeOutStaticcall.t.sol -vv   # baseline: must still be 9/9
forge test --match-path test/TapeOutV4Hook.t.sol -vv
```

If `forge build` reports "Stack too deep", add `via_ir = true` under `[profile.default]` and rerun.
If `setUp` fails with "missing trie node", pin a recent block:
`$env:FORK_BLOCK = (cast block-number --rpc-url https://rpc.xlayer.tech) - 5`

Paste the complete output (both runs) back.

## Test map

| Test | Requirement |
|---|---|
| 00, 00b | PoolManager present, selector equals v4 IHooks.beforeSwap, permission bits, plain swap works |
| 01 | Valid swap permitted by the real circuit; balances move |
| 02 (+12) | Oversize swap rejected by the real circuit; balances unchanged |
| 02b | Boundary: exactly at cap passes, one unit over fails |
| 03 | Malformed input length rejected by the adapter |
| 04 | Nonexistent circuit, wrong circuit width, no code: rejected at deploy |
| 05/06 | Bad value, wrong length, raw output, revert, gas burn, state write: all fail closed, balances unchanged (mock) |
| 07 | Transaction gas too low for the circuit: fails closed |
| 08 | No policy setter on the TapeOut hook; Solidity benchmark owner CAN change the rule |
| 09 | Only the PoolManager can call the hook |
| 10 | Same outcomes across repeated swaps |
| 11 | Hookless pool unaffected |
| 12 | Gas: swap without hook vs Solidity hook vs TapeOut hook; deploy gas; code size |
