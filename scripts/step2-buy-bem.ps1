# MAINNET STEP 2, READ-ONLY. Builds and checks the one transaction that buys exactly 0.13 BEM for the deployment.
# It never signs or sends anything: it prints the cast command for the owner to run, which their browser wallet signs.
#
# The transaction (Uniswap Universal Router 2.1.2 on X Layer, one call, no token approvals):
#   0x0b WRAP_ETH            wrap the sent OKB into WOKB, held by the router
#   0x01 V3_SWAP_EXACT_OUT   exactly 0.13 BEM out of the v3 BEM/WOKB 1 % pool, to the sender; at most MaxOkb WOKB in
#   0x0c UNWRAP_WETH         return the unspent WOKB to the sender as OKB
# Deadline: 10 minutes after this script runs. If the price moves past the limit the swap reverts and only gas is lost.
#
# Usage (repository root):  powershell -ExecutionPolicy Bypass -File scripts\step2-buy-bem.ps1
param(
  [string]$Wallet = "0xD5CBc45B23C01B89664f5CfbbAe8D4D60d842771",
  [string]$MaxOkb = "0.01184"
)
$ErrorActionPreference = "Stop"
$R    = "https://rpc.xlayer.tech"
$UR   = "0x1cd182C94fcF42277B80DBB9060F88024809E61E"   # Universal Router 2.1.2 (poolManager() = v4 PoolManager)
$V3F  = "0x4B2ab38DBF28D31D467aA8993f6c2585981D6804"   # Uniswap v3 factory
$POOL = "0x2CcF8aa17F5DF9Fb5D51C9de12135a913fF29f7A"   # v3 BEM/WOKB 1 %
$QV2  = "0xd1b797d92d87b688193a2b976efc8d577d204343"   # QuoterV2
$WOKB = "0xe538905cf8410324e03A5A23C1c177a474D59b2b"
$BEM  = "0x60e62Efa9405d6873C5deaBD4E6CC91c25363952"   # 8 decimals
$OUT  = "13000000"                                      # 0.13 BEM
$MSG_SENDER   = "0x0000000000000000000000000000000000000001"
$ADDRESS_THIS = "0x0000000000000000000000000000000000000002"

function Fail($m) { Write-Host "STOP: $m" -ForegroundColor Red; exit 1 }
function Num($s) { ($s -split ' ')[0] }

if ((cast chain-id --rpc-url $R) -ne "196") { Fail "RPC is not X Layer mainnet" }
if ((cast call $V3F "getPool(address,address,uint24)(address)" $WOKB $BEM 10000 --rpc-url $R) -ne $POOL) { Fail "v3 factory does not return the expected pool" }
if ((cast call $UR "poolManager()(address)" --rpc-url $R) -ne "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32") { Fail "router check failed" }

$max = cast to-wei $MaxOkb ether
$quote = Num ((cast call $QV2 "quoteExactOutputSingle((address,address,uint256,uint24,uint160))(uint256,uint160,uint32,uint256)" "($WOKB,$BEM,$OUT,10000,0)" --rpc-url $R) | Select-Object -First 1)
if ([decimal]$quote -gt [decimal]$max) { Fail "price moved: 0.13 BEM now costs $(cast from-wei $quote) WOKB, above the $MaxOkb limit" }
$bal = cast balance $Wallet --rpc-url $R
if ([decimal]$bal -lt ([decimal]$max + [decimal]"1000000000000000")) { Fail "wallet balance $(cast from-wei $bal) OKB is too low" }

$path = cast concat-hex $BEM 0x002710 $WOKB
$i0 = cast abi-encode "f(address,uint256)" $ADDRESS_THIS $max
$i1 = cast abi-encode "f(address,uint256,uint256,bytes,bool,uint256[])" $MSG_SENDER $OUT $max $path false "[]"
$i2 = cast abi-encode "f(address,uint256)" $MSG_SENDER 0
$deadline = [DateTimeOffset]::UtcNow.ToUnixTimeSeconds() + 600
$data = cast calldata "execute(bytes,bytes[],uint256)" 0x0b010c "[$i0,$i1,$i2]" $deadline

$null = cast call $UR $data --from $Wallet --value $max --rpc-url $R
if ($LASTEXITCODE -ne 0) { Fail "the simulation reverted; do not send" }
$gas = cast estimate $UR $data --from $Wallet --value $max --rpc-url $R
if ($LASTEXITCODE -ne 0) { Fail "gas estimation failed; do not send" }

$tx = [ordered]@{ chainId = 196; to = $UR; value = $max; data = $data; deadline = $deadline; quoteWokb = $quote; gasEstimate = $gas }
$tx | ConvertTo-Json | Set-Content -Encoding utf8 "deployments\mainnet\step2-buy-bem.tx.json"

Write-Host ""
Write-Host "CHECKED (read-only, nothing sent)" -ForegroundColor Green
Write-Host "  buys        exactly 0.13 BEM ($BEM) to $Wallet"
Write-Host "  sends       $MaxOkb OKB; unspent part returned as OKB"
Write-Host "  quote now   $(cast from-wei $quote) WOKB (incl. 1 % pool fee)"
Write-Host "  gas         $gas"
Write-Host "  data keccak $(cast keccak $data)"
Write-Host "  expires     $([DateTimeOffset]::FromUnixTimeSeconds($deadline).ToLocalTime().ToString('HH:mm:ss')) local time"
Write-Host ""
Write-Host "To send (only after approving step 2), within 10 minutes:"
Write-Host '  $tx = Get-Content deployments\mainnet\step2-buy-bem.tx.json -Raw | ConvertFrom-Json'
Write-Host '  cast send $tx.to $tx.data --value $tx.value --browser --rpc-url https://rpc.xlayer.tech --gas-limit 250000'
