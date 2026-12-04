# Release checkpoints

> **Historical record.** Written during development, before the X Layer mainnet deployment of 2026-12-04, and kept
> unchanged as history. Statements such as "nothing is deployed" describe that time. The current deployment is in
> the [README](../../README.md#x-layer-mainnet-deployment) and [`deployments/mainnet/`](../../deployments/mainnet/).


Local git only (no remote; nothing pushed). Nothing in any checkpoint is deployed to mainnet.

| Tag | Commit | Status |
|---|---|---|
| `phase5-release` | see `git rev-parse phase5-release` | **Incomplete — do not build from it.** Kept unchanged for the record. |
| `phase6a-release` | see `git rev-parse phase6a-release` | Complete, reproducible. Scope B verified on the local fork. |

## Why `phase5-release` is incomplete

`.gitignore` contained the unanchored rule `lib/`, intended for the root Foundry dependency folder. Git applies an
unanchored directory pattern at every depth, so it also excluded **`app/src/lib/`**: the TypeScript policy compiler,
netlist simulator, template recognition, on-chain reads, chain configuration, ABIs and the wallet provider
(10 files at the time). A clone of `phase5-release` therefore cannot build the web app. The checkpoint manifest's
dependency hashes also walked `.git`, so a fresh clone could not reproduce them.

Fixes in `phase6a-release`:

* `.gitignore`: `/lib/` (root only). `app/src/lib/` (11 files) is tracked.
* Dependencies are pinned to commits and verified by content hash, excluding VCS metadata
  (`scripts/install-deps.ps1`, `scripts/tree-hash.cjs`, `docs/checkpoints/phase6a-release.json`):
  * `lib/v4-core`: Uniswap/v4-core `bea7f6d1` with submodules (935 files)
  * `lib/forge-std`: foundry-rs/forge-std `15b2df92` (72 files). The vendored copy is **not** the `v1.17.0` tag
    (`Vm.sol`, `StdCheats.sol` and others differ); it was matched exactly to this master commit.
* Secret audit of every tracked file: no private keys, mnemonics, keystores, `.env` files or credentials. The only
  matches for "private key" are statements that none is used. Local-fork signing uses anvil's unlocked public test
  account; mainnet signing uses the owner's own `--ledger` / `--account`.

The folder `tapeout-staticcall/` (an early copy of three files, identical to their root counterparts or superseded)
has been tracked since `phase5-release`; it is not compiled (`foundry.toml` uses `src/` and `test/`).

## Reproduce `phase6a-release` from a clean clone

```powershell
git clone <path-or-url-of-this-repo> circuitpolicy
cd circuitpolicy
git checkout phase6a-release
powershell -ExecutionPolicy Bypass -File scripts\install-deps.ps1   # clones lib/ at the pinned commits, verifies hashes
forge build
forge test                                                            # 72 tests; forks X Layer over https://rpc.xlayer.tech
cd app
npm ci
npm test                                                              # 46 unit tests
npx next typegen                                                      # generates Next.js route types (see note)
npm run typecheck
npm run build
```

Fork-dependent suites (`npm run test:fork`, Playwright) additionally need `scripts\local-fork.ps1` running.
Toolchain: Foundry 1.10.1 (forge/anvil), solc 0.8.26 (fetched by forge), Node 26.

**Reproduction result (2026-12-04, clean clone of `phase6a-release`):** pinned dependencies
cloned and hash-verified (v4-core 935 files, forge-std 72 files), `forge build` ok, `forge test` **72/72**,
`npm ci` ok, `npm test` **46/46**, `npm run build` ok. `npm run typecheck` failed in the fresh clone
(`LayoutProps` undefined) because Next.js generates its route types only during `dev`/`build`/`typegen`;
with `npx next typegen` first it passes. After the tag, the `typecheck` script runs `next typegen` itself.
