# Phase 4A verification record (as reported from the Windows machine, Dec 3, 2026)

> **Local-fork evidence.** Every result below comes from a local fork of X Layer; addresses created here exist only
> on the fork. The X Layer mainnet deployment is recorded separately in the
> [README](../../README.md#x-layer-mainnet-deployment) and [`deployments/mainnet/`](../../deployments/mainnet/).


This file records results reported by the developer; it is not a live deployment record.
No contract was deployed to mainnet and no transaction was broadcast.

## Environment
| Item | Value |
|---|---|
| OS / shell | Windows, PowerShell |
| Project | <repo> |
| Foundry | 1.10.1 |
| Solidity | 0.8.26 (evm cancun) |
| Node.js | v26.13.0 |
| Network | X Layer mainnet fork, chain ID 196, RPC https://rpc.xlayer.tech |
| Fork block | 77,561,888 |
| forge-std | installed into lib/forge-std (commit: **not yet recorded**) |
| Uniswap v4-core | cloned into lib/v4-core (commit: **not yet recorded** - run `git -C lib\v4-core rev-parse HEAD`) |

## Contracts and circuits
| Item | Address / ID | Evidence |
|---|---|---|
| Uniswap v4 PoolManager | 0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32 | Uniswap v4 deployments page (X Layer); 24,009 bytes of code at block 77,561,888 |
| TapeGate processor | 0xB57A16b229594393D6aed95FD3279442c470De8d | TapeGate README; eval calls |
| Circuit 1 `size_le` | 32 inputs, 1 output, 208 gates | circuitInfo(1); EVAL-ABI.md; 11 live probes |
| Circuit 4 `signal_and` | 3 inputs, 1 output, 4 gates | circuitInfo(4); netlist decoded as in0 AND in1 AND in2 |
| ProofDrop processor | 0xfdBAb05882Fad8556e4f64f74e8532e95CcE7CAc | circuit 1: 17 in, 9 out, 403 gates |
| TapeOut factory | 0x1f09DAeFA827f02CBb40967cc91b259763760761 | UUPS proxy; owner = Safe 0xB3D85b42…3138 (3 of 5) |
| Processor beacon | 0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C | owner() = 0x0; implementation 0x977f…29B2 |

## Commands executed
```powershell
forge build
forge test --match-path test/TapeOutStaticcall.t.sol -vv
forge test --match-path test/TapeOutV4Hook.t.sol -vv
```

## Results (reported)
- Compilation: 58 files, 0 errors.
- TapeOutStaticcall.t.sol: 9 passed, 0 failed.
- TapeOutV4Hook.t.sol: 14 passed, 0 failed.
- Total 23 passed, 0 failed, 0 skipped.

## Benchmarks (reported, warm pools, same 0.5-token exact-input swap)
| Measure | Gas |
|---|---|
| Hookless swap | 136,303 |
| Configurable Solidity hook swap | 144,025 (+7,722) |
| TapeOut hook swap (208-gate circuit) | 649,714 (+513,411) |
| Solidity hook deployment | 625,769 |
| TapeOut hook deployment (incl. circuit validation calls) | 1,396,502 |
| Runtime bytecode | Solidity 2,365 B; TapeOut 3,581 B |
| TapeGate circuit 2 under STATICCALL | 504,137 (32 in, 208 gates) |
| TapeGate circuit 4 under STATICCALL | 36,406 (3 in, 4 gates) |

At 0.02 gwei and OKB = $85.60 (Dec 1, 2026), the TapeOut overhead of ~513k gas is about $0.0009 per swap.

## Security assumptions
- Deployed processors are treated as immutable because their beacon owner is the zero address
  (bytecode-level check; implementation source not verified).
- The TapeOut factory remains upgradeable by a 3-of-5 Safe; this cannot change deployed processors'
  beacon but could change future `isCPU` answers.
- Circuits are pure functions (no state, no external calls) per protocol design and observed behavior.

## Known limitations found in 4A
- TapeOut `eval` zero-pads short input and ignores extra bytes: callers must enforce length.
- 4A hook rounded size DOWN: up to (UNIT - 1) wei above the cap could pass (fixed in 4B).
- In the 4A demo the cap was a circuit INPUT supplied by Solidity, so TapeOut performed only the
  comparison (addressed by the 4B policy hook with constants baked into circuits).
- Hooks were placed with `deployCodeTo` (addressed by the 4B CREATE2 test).
