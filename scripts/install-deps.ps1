# Installs the Solidity dependencies (lib/ is not in git) at the exact pinned commits, then verifies their content
# against the hashes recorded in docs\checkpoints\phase6a-release.json. Read-only network access to GitHub; no secrets.
# Usage (from the repo root):  powershell -ExecutionPolicy Bypass -File scripts\install-deps.ps1
$ErrorActionPreference = "Stop"
$root = Split-Path -Parent $PSScriptRoot
Set-Location $root

$deps = @(
  @{ dir = "lib/v4-core";   url = "https://github.com/Uniswap/v4-core";       commit = "bea7f6d1c11cd5dc4f0d5151ffa37a1c239feee6"; submodules = $true },
  @{ dir = "lib/forge-std"; url = "https://github.com/foundry-rs/forge-std";  commit = "15b2df92a05d4d2f76a06653872fefb287e0e01c"; submodules = $false }
)
$manifest = Get-Content (Join-Path $root "docs/checkpoints/phase6a-release.json") -Raw | ConvertFrom-Json

foreach ($d in $deps) {
  $path = Join-Path $root $d.dir
  if (Test-Path $path) {
    Write-Host "$($d.dir) exists: verifying only"
  } else {
    Write-Host "cloning $($d.url) @ $($d.commit)"
    git clone -q $d.url $path
    git -C $path checkout -q $d.commit
    if ($d.submodules) { git -C $path submodule update -q --init --recursive }
  }
  $got = node (Join-Path $root "scripts/tree-hash.cjs") $path | ConvertFrom-Json
  $want = $manifest.dependencies.($d.dir)
  if ($got.sha256 -ne $want.sha256 -or $got.files -ne $want.files) {
    throw "$($d.dir): content hash $($got.sha256) ($($got.files) files) does not match the checkpoint $($want.sha256) ($($want.files) files)"
  }
  Write-Host "$($d.dir): OK ($($got.files) files, $($got.sha256))"
}
Write-Host "Dependencies match the checkpoint."
