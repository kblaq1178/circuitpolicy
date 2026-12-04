# CircuitPolicy — X Layer mainnet deployment plan

**Status: plan only. Nothing has been broadcast.** Every transaction below is signed and sent by the owner with
their own wallet. The assistant does not hold, request or handle keys, and does not broadcast.
Deadline: **Dec 7 2026, 23:59 UTC**.

## 0. Re-verified today (2026-12-04, read-only, mainnet block 77,597,054)

| Check | Result |
|---|---|
| Chain id | 196 |
| Uniswap v4 PoolManager `0x360E…FB32` | code present (24,009 bytes) |
| CREATE2 deployer `0x4e59…956C` | present |
| Predicted hook `0x05792e95d53a1f9f0856b8590097C96A6409E080` | **unoccupied** |
| Hook init code | 4,734 bytes, keccak `0x7fbc2566…ded8`, salt 12,433 (unchanged) |
| TapeOut factory `0x1f09…0761` | ERC-1967 UUPS proxy → implementation `0x336e9f0f4c3fee7c8c803377e4dea00293f4ae2a`; owner Safe `0xB3D8…3138`, **3 of 5** owners (checked live) |
| Factory fees | `deployFee` 0.1 BEM, `protocolFee` 0.01 BEM (unchanged) |
| Gas price | 0.02 gwei |
| `DeployMainnet.s.sol` simulation | **passes**: 1,402,189 gas, max 0.000056 OKB, runtime 4,428 bytes. No broadcast |

## 1. Decisions needed from the owner before anything is sent

1. **Scope** (see §3): A (hook + published circuit + bound pool, read-only verification on mainnet) or
   B (A plus liquidity and one real enforced swap, done with `cast`, not the app).
2. **Pool tokens.** A real pool needs two real tokens. Options: an existing pair (e.g. WOKB and a stablecoin; token
   addresses to be verified on-chain first) at an unused fee tier with tiny liquidity, or a demo token the owner deploys. The project rules exclude building a token
   *product*; a throwaway demo token is the owner's call.
3. **Processor.** Create our own TapeOut processor (0.1 BEM; we set the mint price) or tape out on an existing
   one we are allowed to use. The plan assumes our own.
4. **Signer.** A hardware wallet (`--ledger`) or a Foundry keystore (`--account <name>`, created by the owner with
   `cast wallet import`). It must be a **plain EOA** (or a wallet that accepts ERC-1155): an
   EIP-7702-delegated account without `onERC1155Received` cannot receive gate mints.

## 2. What the operator wallet needs

| Item | Amount | Notes |
|---|---|---|
| OKB (gas + tape-out) | **≥ 0.01 OKB** recommended | needed: hook ≤ 0.000056, tape-out 0.0013, binding ~0.00002, approvals/mint ~0.0001; the rest is headroom |
| BEM | **≥ 0.15 BEM** | 0.1 processor + 0.01 protocol fee + 141 × mint price (0.0141 at 0.0001 BEM/gate). **Where to buy BEM and its price were not checked** |
| Scope B only | the two pool tokens, small amounts | liquidity; fully at market risk |

## 3. Scope options

**A. Deploy and prove (recommended for the deadline; low risk, ~1–2 h of owner time).**
Hook on mainnet, one Launch Guard circuit published through the live TapeOut factory, one pool created and bound
with `bindAndInitialize`. The app verifies everything **read-only on mainnet**: binding, byte-identical netlist,
parameter recovery, live `eval` in the Simulator. Enforcement (allowed and rejected swaps) is shown on the local
fork, labelled as local. Nothing new to build.

**B. A plus real swaps.** Liquidity through v4 `PositionManager` and swaps through `Universal Router` (or a v4
router), driven from `cast`. This needs new, untested call encodings for two periphery contracts whose
mainnet addresses must first be verified, and real tokens at risk. It is not supported by the app; estimate
½–1 day including a fork rehearsal. Do it only if A is done by Dec 6.

## 4. Procedure (scope A)

Every step is first **rehearsed on the local fork** with the same commands against `--rpc-url local`.

**Step 1 — dry run (no transaction; can be repeated any time)**
```powershell
cd <repo>
Remove-Item Env:CONFIRM_MAINNET_DEPLOY -ErrorAction SilentlyContinue
forge script script/DeployMainnet.s.sol --rpc-url xlayer --sender <OPERATOR_ADDRESS>
```
Check: predicted hook `0x0579…E080`, init code hash `0x7fbc…ded8`, "SIMULATION ONLY".

**Step 2 — deploy the hook (owner, after written approval)**
```powershell
$env:CONFIRM_MAINNET_DEPLOY = "I_APPROVE"
forge script script/DeployMainnet.s.sol --rpc-url xlayer --broadcast --ledger --sender <OPERATOR_ADDRESS>
Remove-Item Env:CONFIRM_MAINNET_DEPLOY
```
Verify afterwards (read-only):
```powershell
cast code 0x05792e95d53a1f9f0856b8590097C96A6409E080 --rpc-url https://rpc.xlayer.tech | cast keccak
cast call 0x05792e95d53a1f9f0856b8590097C96A6409E080 "POOL_MANAGER()(address)" --rpc-url https://rpc.xlayer.tech
```
If someone deploys first: CREATE2 makes the address depend only on the init code, so anyone can deploy the
**identical** contract there. It has no owner and no initializer, so that is harmless. The pre-flight then reports
"address already occupied": compare the runtime code hash with a fork deployment and use it.

**Step 3 — source verification on OKLink.** Use the `forge verify-contract` command in `DEPLOYMENT.md` §4. First
confirm the current OKLink verifier endpoint and API key; this has not been tested.

**Step 4 — app for mainnet.** Build with:
```powershell
$env:NEXT_PUBLIC_MAINNET_HOOK = "0x05792e95d53a1f9f0856b8590097C96A6409E080"
$env:NEXT_PUBLIC_ENABLE_MAINNET_WRITES = "true"
cd app; npm run build; npm run start
```
Before any public hosting, remove `app/public/deployments/local.json` and `fixture.json` so local-fork options do
not appear.

**Step 5 — publish the circuit (owner's wallet in the app, Publish & Bind, network = X Layer mainnet).**
Policy: Launch Guard, with the parameters and token units chosen in decision 2. Each step shows the exact call,
spend and gas before signing:
1. approve factory (0.1 BEM)
2. create processor
3. approve gates
4. mint gates
5. tape out (0.0013 OKB)

The page then re-reads the netlist and must report **byte-identical**.

**Step 6 — bind and create the pool.** In the same page, enter the two token addresses (the app checks their
on-chain decimals against the policy), choose the fee tier and price, then *Bind the policy and create the pool*.
The page must then report **Binding verified**.

**Step 7 — verify independently (read-only):** Pools → the new pool (binding, creator, byte-identical circuit,
recovered parameters); Simulator with the live `eval` on the published circuit; `cast call <hook> "policyOf(bytes32)"`.
Record the addresses and tx hashes in `deployments/mainnet.json` and `VERIFICATION-4B.md`.

## 5. Risks

* **First mainnet use of the injected-wallet path.** All automated tests used the local unlocked account. The
  same code path signs through the browser wallet, but it has not been exercised on chain 196. Mitigation: a
  rehearsal with an injected wallet (e.g. Rabby or MetaMask pointed at the fork, chain id 31337) before mainnet.
* **Pool creation is permanent.** One policy per PoolKey forever: wrong units or parameters require a new pool
  (different fee tier or tokens).
* **No audit.** The hook holds no funds and has no admin, but a pool bound to a faulty policy can still block or
  allow swaps wrongly. Keep liquidity tiny and say "unaudited" in the submission.
* **TapeOut factory is upgradeable** by its 3-of-5 Safe. `isCPU` is trusted at bind time only.
* The BEM supply route and price are unknown (a blocker if BEM cannot be obtained in time).

## 6. Timeline to the deadline

| When (UTC) | What | Who |
|---|---|---|
| Dec 4 | Decisions 1–4; acquire OKB and BEM; record the local-fork demo video | owner |
| Dec 5 | Injected-wallet rehearsal on the fork; Steps 1–4 on mainnet | owner (assistant prepares and checks read-only) |
| Dec 5–6 | Steps 5–7; update docs with real addresses and tx hashes | owner + assistant |
| Dec 6 | Scope B only if A is done; otherwise freeze | — |
| Dec 7, by 12:00 | Code freeze; submit before 23:59 | owner |

## 7. Rollback / failure handling

* The hook cannot be undeployed or changed. If a bug is found, deploy a corrected hook at a new address (new
  init code → new salt) and bind new pools there; old pools keep their binding.
* A failed step costs only that transaction's gas. The app simulates every step before signing, so a reverting
  call is shown and not sent.
