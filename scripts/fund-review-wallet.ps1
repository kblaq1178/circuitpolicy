# LOCAL FORK ONLY. Funds a disposable review wallet on the running anvil fork so it can be used from a real browser
# wallet extension (MetaMask / Rabby / OKX Wallet) against http://127.0.0.1:8545, chain id 31337.
# Needs only the wallet's PUBLIC address. No key is read or stored. Refuses to run against any chain but 31337.
# Usage:  powershell -ExecutionPolicy Bypass -File scripts\fund-review-wallet.ps1 -Address 0xYourDisposableAddress
param(
  [Parameter(Mandatory = $true)][string]$Address,
  [string]$Rpc = "http://127.0.0.1:8545"
)
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
if ($Address -notmatch '^0x[0-9a-fA-F]{40}$') { throw "Not an address: $Address" }
if ((cast chain-id --rpc-url $Rpc) -ne "31337") { throw "Refusing: $Rpc is not the local fork (chain id 31337)" }

$d = Get-Content (Join-Path $root "deployments/local.json") -Raw | ConvertFrom-Json
$dev = $d.devAccount   # anvil public test account #0, UNLOCKED inside anvil

# 10 local OKB for gas
cast rpc anvil_setBalance $Address "0x8AC7230489E80000" --rpc-url $Rpc | Out-Null
# demo tokens and BEM, transferred from the unlocked local test account
foreach ($t in @($d.token0, $d.token1)) {
  $dec = [int](cast call $t "decimals()(uint8)" --rpc-url $Rpc)
  $amt = "1000000" + ("0" * $dec)   # 1,000,000 tokens
  cast send $t "transfer(address,uint256)(bool)" $Address $amt --from $dev --unlocked --rpc-url $Rpc | Out-Null
}
cast send $d.bem "transfer(address,uint256)(bool)" $Address "100000000000" --from $dev --unlocked --rpc-url $Rpc | Out-Null   # 1,000 BEM (8 decimals)

Write-Host "LOCAL FORK ONLY. Funded $Address with:"
Write-Host ("  OKB   " + (cast balance $Address --ether --rpc-url $Rpc))
foreach ($t in @($d.token0, $d.token1, $d.bem)) {
  $sym = cast call $t "symbol()(string)" --rpc-url $Rpc
  $dec = [int](cast call $t "decimals()(uint8)" --rpc-url $Rpc)
  $raw = (cast call $t "balanceOf(address)(uint256)" $Address --rpc-url $Rpc).Split(" ")[0]
  Write-Host ("  {0,-6} {1}" -f $sym.Trim('"'), ([decimal]$raw / [decimal][math]::Pow(10, $dec)))
}
