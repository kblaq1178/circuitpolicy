# CircuitPolicy — public release (mainnet mode)

**Status (2026-12-04):** checkpoints C0–C5 of [`docs/history/MAINNET-PLAN.md`](../history/MAINNET-PLAN.md) §4 are done on X Layer mainnet,
each signed by the owner after an explicit approval: the hook, circuit 1 and the bound USDT/WOKB pool (records in
[`deployments/mainnet/`](../../deployments/mainnet/)). C6–C8 (liquidity, demo swaps) were **not** done on mainnet: the pool
is intentionally empty, and liquidity and swaps were tested on the local fork only. Hosting the read-only frontend is
checkpoint **C9**.

## 1. Two modes, one codebase

| | Local demonstration mode (default build) | Mainnet release mode (`NEXT_PUBLIC_RELEASE=mainnet`) |
|---|---|---|
| Networks offered | Local fork and X Layer mainnet (selector) | X Layer mainnet only; the local option and `public/deployments/*.json` are ignored |
| Banner | amber "LOCAL FORK — … never to mainnet" | dark "Reading live X Layer mainnet. Mainnet transactions are enabled / disabled" |
| Wallets | local test account (anvil, unlocked) or a browser wallet | browser wallet only (the local account needs `local.json`, which release mode never loads) |
| Pool discovery | events from the fork block | `NEXT_PUBLIC_MAINNET_POOLS` (the public RPC serves only 100-block log ranges); ids derived from keys and checked against `policyOf` |
| Time control | yes (anvil) | none |
| Explorer links | none | OKLink for every address and transaction |

Disclosures shown in both modes: footer "unaudited research software, no production security claimed"; landing page
*Trust assumptions*: TapeOut factory is an upgradeable proxy owned by a 3-of-5 Safe (`isCPU` trusted at bind time
only), processors' beacon owner is the zero address (bytecode-level evidence), hook has no owner, **nothing audited**,
and whether the hook is deployed (text switches when `NEXT_PUBLIC_MAINNET_HOOK` is set). The app contains no
liquidity solicitation: no rewards, no invitations to provide liquidity, no yield figures.

## 2. Contract source verification (after C3)

Dry-run verified offline: `--show-standard-json-input` produces 13 sources, viaIR, 200 runs, evm cancun.

```powershell
$env:OKLINK_API_KEY = "<owner's OKLink API key; never commit it>"
forge verify-contract 0x05792e95d53a1f9f0856b8590097C96A6409E080 src/TapeOutPolicyHook.sol:TapeOutPolicyHook `
  --chain 196 --compiler-version 0.8.26 --via-ir --num-of-optimizations 200 --evm-version cancun `
  --constructor-args 0x000000000000000000000000360e68faccca8ca495c1b759fd9eee466db9fb320000000000000000000000001f09daefa827f02cbb40967cc91b259763760761 `
  --verifier oklink --verifier-url "https://www.oklink.com/api/v5/explorer/contract/verify-source-code-plugin/XLAYER" `
  --verifier-api-key $env:OKLINK_API_KEY --watch
Remove-Item Env:OKLINK_API_KEY
```
The OKLink endpoint path is the one OKLink documents for Foundry; confirm it on OKLink's developer page before use
(not testable before the contract exists). Fallback: OKLink's web form with the standard JSON input from
`--show-standard-json-input`.

## 3. Production frontend build (after C5, when the pool exists)

```powershell
cd <repo>\app
$env:NEXT_PUBLIC_RELEASE = "mainnet"
$env:NEXT_PUBLIC_MAINNET_HOOK = "0x05792e95d53a1f9f0856b8590097C96A6409E080"
# $env:NEXT_PUBLIC_ENABLE_MAINNET_WRITES = "true"   # only for a build that may send transactions; leave unset for the public site
# from the bindAndInitialize receipt (tx 0xcff5e2a3…184f): currency0/currency1 sorted, fee, tickSpacing, block number
$env:NEXT_PUBLIC_MAINNET_POOLS = '[{"currency0":"0x1E4a5963aBFD975d8c9021ce480b42188849D41d","currency1":"0xe538905cf8410324e03A5A23C1c177a474D59b2b","fee":3000,"tickSpacing":60,"block":77630475}]'
npm ci
npm run typecheck
npm test
npm run build
npm run start     # http://localhost:3000, check before hosting
```
`NEXT_PUBLIC_*` values are compiled into the bundle: they are public by design and must never hold secrets.
Pre-hosting check (on the built site): banner says mainnet; no "Local fork" option; Pools lists the pool; the pool
page shows the bound policy as *verified* with its recovered parameters; every hash links to OKLink; the landing page
shows the deployed-hook sentence.

The **public site is read-only**: omit `NEXT_PUBLIC_ENABLE_MAINNET_WRITES`. Every write control is then disabled, the
Liquidity form is not shown, and a pool with no liquidity shows *Verified policy, no liquidity* in place of the Trade
form (with a link to simulate swaps against the policy). A build with writes enabled, and the local build, keep the full
Trade and Liquidity forms.

## 4. Hosting (checkpoint C9, owner's decision)

The build is a standard Next.js app (all routes static): any Node host (`npm run start`) or a platform such as
Vercel. The owner chooses the host and account; the assistant does not create accounts, push or publish.

### Vercel (read-only public site)

Vercel builds from a Git repository, so the repository must be on GitHub first (pushing is the owner's step).
In *Add New → Project → Import*, set:

| Setting | Value |
|---|---|
| Root Directory | `app` |
| Framework Preset | Next.js (detected) |
| Install / Build / Output | defaults (`npm install`, `next build`, `.next`) |
| Node.js version | 22.x or 24.x (Next.js needs ≥ 20.9) |

Environment variables (Production and Preview), exactly:

| Name | Value |
|---|---|
| `NEXT_PUBLIC_RELEASE` | `mainnet` |
| `NEXT_PUBLIC_MAINNET_HOOK` | `0x05792e95d53a1f9f0856b8590097C96A6409E080` |
| `NEXT_PUBLIC_MAINNET_POOLS` | `[{"currency0":"0x1E4a5963aBFD975d8c9021ce480b42188849D41d","currency1":"0xe538905cf8410324e03A5A23C1c177a474D59b2b","fee":3000,"tickSpacing":60,"block":77630475}]` |

Do **not** add `NEXT_PUBLIC_ENABLE_MAINNET_WRITES`. No secret belongs here: every `NEXT_PUBLIC_*` value is compiled
into the public bundle, and the app needs no server-side keys (it reads the public X Layer RPC from the browser).
`NEXT_PUBLIC_*` values are fixed at build time, so changing one needs a redeploy.

`next.config.ts` sends baseline security headers on every route (no framing by other sites, `nosniff`, a strict
referrer policy). After the first deploy, check on the `*.vercel.app` URL: the pre-hosting checklist above; the pool
page at `/explorer?pool=0xfe406f04c3066b1002ac697f16745989a5c50260c6ccb4c89590f021f864870a`; a circuit check at
`/inspect?processor=0xbDc0449eeEc58b4B3eA4Cc29BF1D2e232187Fbef&circuit=1`; and the headers
(`curl.exe -sI https://<project>.vercel.app/` shows `x-frame-options: DENY`).

## 5. Known limitations of mainnet mode

* The Pools list shows the pools in `NEXT_PUBLIC_MAINNET_POOLS` (a rebuild adds one); an indexer is not built. Any bound pool opens by id (`/explorer?pool=<id>`) without a rebuild: the binding's creation time locates its `Initialize` event (a few block reads, about 6 s on the public RPC).
* *Your positions* scans the first 20,000 blocks (~5.5 h at 1 block/s) after pool creation in 100-block windows;
  later positions: enter the id (shown when minted, and on OKLink).
* Native-OKB pools are not supported; use WOKB.
* First mainnet use of the browser-wallet path happens at C4; rehearse on the fork with a real extension first
  (`docs/guides/REVIEW-GUIDE.md` §4).
