<#
.SYNOPSIS
  LOCAL ONLY. Starts an anvil fork of X Layer and deploys the CircuitPolicy demo environment.
  Nothing is broadcast to X Layer mainnet. Uses anvil's well-known, public, UNLOCKED test account 0
  (no private key is read, stored or needed).

  Usage (from the repo root):
    powershell -ExecutionPolicy Bypass -File scripts\local-fork.ps1
  Leaves anvil running in this window; press Ctrl+C to stop it.
#>
param(
  [string]$ForkUrl = "https://rpc.xlayer.tech",
  [int]$ForkBlock = 0,
  [int]$ChainId = 31337,
  [int]$Port = 8545
)
$ErrorActionPreference = "Continue"  # native tools write warnings to stderr; exit codes are checked explicitly
Set-Location (Split-Path $PSScriptRoot -Parent)
$rpc = "http://127.0.0.1:$Port"
$dev = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266" # anvil default account 0 (public test account)

Remove-Item deployments\fork-baseline.json -ErrorAction SilentlyContinue   # belongs to a previous anvil instance
New-Item -ItemType Directory -Force logs | Out-Null
if ($ForkBlock -eq 0) {
  if ($env:FORK_BLOCK) { $ForkBlock = [int]$env:FORK_BLOCK } else { $ForkBlock = 77561888 }
}
Write-Host "Starting anvil: fork of X Layer at block $ForkBlock, LOCAL chain id $ChainId, $rpc"
$anvil = Start-Process anvil -ArgumentList @("--fork-url", $ForkUrl, "--fork-block-number", $ForkBlock, "--chain-id", $ChainId, "--port", $Port, "--block-time", "2") -PassThru -NoNewWindow `
  -RedirectStandardOutput "logs\anvil.log" -RedirectStandardError "logs\anvil.err.log"   # evidence for RPC/upstream issues

for ($i = 0; $i -lt 60; $i++) {
  try { $null = cast chain-id --rpc-url $rpc 2>$null; if ($LASTEXITCODE -eq 0) { break } } catch {}
  Start-Sleep -Milliseconds 500
}
if ((cast chain-id --rpc-url $rpc) -ne "$ChainId") { throw "anvil did not start" }

# On X Layer mainnet this well-known address carries EIP-7702 delegation code without onERC1155Received,
# so TapeOut gate mints (ERC-1155) to it revert. Clear the code on the LOCAL fork so it behaves as a plain EOA.
cast rpc anvil_setCode $dev 0x --rpc-url $rpc | Out-Null
# Gas token (OKB on X Layer) for the dev account: local balance only.
cast rpc anvil_setBalance $dev "0x3635C9ADC5DEA00000" --rpc-url $rpc | Out-Null   # 1000 OKB (local)

$env:FORK_BLOCK = "$ForkBlock"
forge script script/DeployLocal.s.sol --rpc-url $rpc --broadcast --unlocked --sender $dev
if ($LASTEXITCODE -ne 0) { Stop-Process $anvil.Id; throw "deployment failed" }

# Fund the dev account with BEM (local storage write; BEM pays TapeOut processor creation and gate minting)
$d = Get-Content deployments\local.json -Raw | ConvertFrom-Json
$slot = $d.bemBalanceSlot
$amount = "0x" + ("{0:x}" -f 1000000000000).PadLeft(64, "0")   # 10,000 BEM (8 decimals), local
cast rpc anvil_setStorageAt $d.bem $slot $amount --rpc-url $rpc | Out-Null
$bal = cast call $d.bem "balanceOf(address)(uint256)" $dev --rpc-url $rpc

# Pool Explorer fixture: a Launch Guard circuit published through the real TapeOut factory and bound to
# LAUNCH/dUSD at the 1% tier (the Publish page defaults to 0.30%, so they never collide).
forge script script/SeedFixture.s.sol --rpc-url $rpc --broadcast --unlocked --sender $dev
if ($LASTEXITCODE -ne 0) { Stop-Process $anvil.Id; throw "fixture seeding failed" }

# Clean baseline: tests revert to this snapshot BEFORE they run (and re-arm it), so an interrupted test run
# can never leave state (e.g. an already-bound pool) that breaks the next one.
$snap = (cast rpc evm_snapshot --rpc-url $rpc).Trim('"')
@{ snapshot = $snap; warning = "LOCAL ANVIL FORK ONLY" } | ConvertTo-Json | Set-Content -Encoding ascii deployments\fork-baseline.json
Write-Host ""
Write-Host "LOCAL FORK READY (not mainnet)"
Write-Host "  RPC           $rpc  (chain id $ChainId)"
Write-Host "  hook          $($d.hook)"
Write-Host "  tokens        $($d.token0) / $($d.token1)"
Write-Host "  dev account   $dev  BEM balance $bal"
Write-Host "Start the app:  cd app; npm run dev   then open http://localhost:3000"
Wait-Process $anvil.Id
