# Deploying the hook to X Layer mainnet with a browser wallet

**Status: deployed on 2026-12-04 by the owner's wallet, tx `0xbf1465ded871f11ed894db12c056b9cc8560c8c4ad9b61a78615b025c126b36b`, block 77,626,659; see `deployments/mainnet/hook.json`.** The sections below record how it was prepared and checked.

The transaction is in `deployments/mainnet/hook-deploy-tx.json`:

| Field | Value |
|---|---|
| Network | X Layer mainnet, chain 196 |
| To | `0x4e59b44847b379578588920cA78FbF26c0B4956C` (the standard deterministic CREATE2 deployer) |
| Value | 0 |
| Data | salt 12433 (32 bytes) + `TapeOutPolicyHook` creation code + constructor args, 4,766 bytes |
| Data keccak | `0x08199b4eac9614deed832cde6c3575ab2e6ae0d927059d6d66a06d5d7a1e102a` |
| Gas limit | 1,250,000 (estimate 1,033,610) |
| Cost | about 0.000025 OKB at 0.02 gwei |
| Creates | hook `0x05792e95d53a1f9f0856b8590097C96A6409E080` |

Constructor args: PoolManager `0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32`, TapeOut factory `0x1f09DAeFA827f02CBb40967cc91b259763760761`.

## 1. How the data was verified (2026-12-04, block 77,624,713)

Three independent routes give the same result:

1. **Built by hand with Foundry tools.** `forge inspect … bytecode` plus `cast abi-encode` of the constructor args gives init-code hash `0x7fbc2566…ded8`. `cast create2` with salt 12433 gives `0x05792e95…E080`.
2. **Forge's own deploy script.** A simulation-only run of `script/DeployMainnet.s.sol` prints the same init-code hash, salt and address. The transaction input it would send is byte-for-byte identical to the file.
3. **Live mainnet simulation.** `eth_call` of the data to the deployer returns `0x05792e95…e080`. `eth_estimateGas` returns 1,033,610. The target address has no code yet.

The address's low bits encode exactly `beforeInitialize | beforeSwap`, which `DeployMainnet.s.sol` also checks.

## 2. Re-check it yourself (read-only, sends nothing)

Run these from the repository root in PowerShell:

```powershell
$tx = Get-Content deployments\mainnet\hook-deploy-tx.json -Raw | ConvertFrom-Json
cast keccak $tx.data
cast call $tx.to $tx.data --rpc-url https://rpc.xlayer.tech
cast code 0x05792e95d53a1f9f0856b8590097C96A6409E080 --rpc-url https://rpc.xlayer.tech
forge script script/DeployMainnet.s.sol --rpc-url https://rpc.xlayer.tech
```

Expected results, in order:
1. `0x08199b4e…102a`.
2. `0x05792e95…e080`.
3. `0x`, meaning the address is still empty.
4. The same init-code hash, salt 12433 and "SIMULATION ONLY".

## 3. Send it (only after approval)

Foundry's browser-wallet signer serves a local page at `http://localhost:9545`. Your extension connects there and signs; no key leaves the wallet.

```powershell
$tx = Get-Content deployments\mainnet\hook-deploy-tx.json -Raw | ConvertFrom-Json
cast send $tx.to $tx.data --browser --rpc-url https://rpc.xlayer.tech --gas-limit 1250000
```

In the wallet prompt, check before signing:
- The network is X Layer (196).
- The recipient is `0x4e59b448…956C`.
- The value is 0.
- The fee is a fraction of a cent.

Fallback: if the browser signer doesn't work with your wallet, send the same `to`, `value` 0 and `data` with your wallet's hex-data field. In MetaMask, turn on Settings → Advanced → "Show hex data" first.

## 4. After it is mined

```powershell
cast code 0x05792e95d53a1f9f0856b8590097C96A6409E080 --rpc-url https://rpc.xlayer.tech
cast call 0x05792e95d53a1f9f0856b8590097C96A6409E080 "POOL_MANAGER()(address)" --rpc-url https://rpc.xlayer.tech
cast call 0x05792e95d53a1f9f0856b8590097C96A6409E080 "TAPEOUT_FACTORY()(address)" --rpc-url https://rpc.xlayer.tech
```

Expected results, in order:
1. The code is 4,428 bytes.
2. `0x360E68fa…FB32`.
3. `0x1f09DAeF…0761`.

Then verify the source on OKLink (`docs/deployment/RELEASE.md` §2).

## 5. Source verification

- **Sourcify: exact match** (2026-12-04 14:55 UTC). Runtime bytecode including the metadata hash; compiler 0.8.26, via-IR, 200 runs, cancun. Check: `https://sourcify.dev/server/v2/contract/196/0x05792e95d53a1f9f0856b8590097C96A6409E080`. The creation match is not computed because the hook was deployed through the CREATE2 deployer.
- **OKLink: pending.** oklink.com was unreachable from the deployment network. Run the command in `docs/deployment/RELEASE.md` §2 from a network that reaches it.
