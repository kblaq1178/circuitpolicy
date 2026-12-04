# TapeOut STATICCALL feasibility test (read-only, local fork)

> **Historical record.** Written during development, before the X Layer mainnet deployment of 2026-12-04, and kept
> unchanged as history. Statements such as "nothing is deployed" describe that time. The current deployment is in
> the [README](../../README.md#x-layer-mainnet-deployment) and [`deployments/mainnet/`](../../deployments/mainnet/).


Nothing here sends a transaction, deploys to mainnet or needs a private key.

## 1. Environment check (PowerShell)

```powershell
node -v; npm -v; git --version
Get-Command pnpm, yarn, bun -ErrorAction SilentlyContinue | Select-Object Name, Source
forge --version; cast --version; anvil --version
cast chain-id --rpc-url https://rpc.xlayer.tech          # expect 196
cast block-number --rpc-url https://rpc.xlayer.tech
cast call 0xfdBAb05882Fad8556e4f64f74e8532e95CcE7CAc "eval(uint256,bytes)(bytes)" 1 0x7b6200 --rpc-url https://rpc.xlayer.tech   # expect 0x7d01
Get-PSDrive C | Select-Object @{n='FreeGB';e={[math]::Round($_.Free/1GB,1)}}
```

## 2. Set up the project

```powershell
cd $HOME
forge init tapeout-staticcall --no-git        # creates the folder and installs forge-std
cd tapeout-staticcall
Remove-Item src\*, test\*, script\* -ErrorAction SilentlyContinue
# copy foundry.toml (overwrite) and test\TapeOutStaticcall.t.sol from this repository into this folder
forge build                                   # downloads solc 0.8.26 on first run
```

## 3. Run the test

```powershell
forge test -vv
```

If it fails in `setUp` with "missing trie node" / "header not found", the public RPC does not keep
state that old. Pin a recent block instead and run again:

```powershell
$env:FORK_BLOCK = (cast block-number --rpc-url https://rpc.xlayer.tech) - 5
forge test -vv
```

Paste the full output back into the chat.

## What each test proves

| Test | Proves |
|---|---|
| 01 | Right chain (196), contracts exist, selector 0x934d06ea is eval(uint256,bytes) |
| 02 | eval works under STATICCALL and returns the published outputs 0x7d01 / 0x5901; logs gas |
| 03 | The `view`-interface call path a hook would use compiles and runs |
| 04 | Same input, same output and same gas, five times |
| 05 | Gas for realistic decision circuits (208-gate, 4-gate) |
| 06 | A nonexistent circuit reverts with "no circuit" (safe failure) |
| 07 | Hazard: wrong input length is NOT rejected; hooks must check it |
| 08 | Control: a state-writing call (WOKB deposit) fails under STATICCALL, so test 02 is meaningful |
| 09 | Processor beacon has no owner (frozen); factory is owned by a Safe |
