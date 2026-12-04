# CircuitPolicy — public release (mainnet mode)

**Nothing here has been executed against mainnet.** Each mainnet step maps to an approval checkpoint in
`MAINNET-PLAN.md` §4 (C0–C8) and is signed by the owner. Hosting the frontend publicly is checkpoint **C9**.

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
$env:NEXT_PUBLIC_ENABLE_MAINNET_WRITES = "true"
# from the bindAndInitialize receipt: currency0/currency1 sorted, fee, tickSpacing, block number
$env:NEXT_PUBLIC_MAINNET_POOLS = '[{"currency0":"0x1E4a5963aBFD975d8c9021ce480b42188849D41d","currency1":"0xe538905cf8410324e03A5A23C1c177a474D59b2b","fee":3000,"tickSpacing":60,"block":<BIND_BLOCK>}]'
npm ci
npm run typecheck
npm test
npm run build
npm run start     # http://localhost:3000, check before hosting
```
`NEXT_PUBLIC_*` values are compiled into the bundle: they are public by design and must never hold secrets.
Pre-hosting check (read-only, on the built site): banner says mainnet; no "Local fork" option; Pools lists the pool;
pool page shows *Binding verified*-equivalent data, recovered parameters, Trade and Liquidity; every hash links to
OKLink; landing page shows the deployed-hook sentence.

To build a **read-only** public site (no transactions), omit `NEXT_PUBLIC_ENABLE_MAINNET_WRITES`.

## 4. Hosting (checkpoint C9, owner's decision)

The build is a standard Next.js app (all routes static): any Node host (`npm run start`) or a platform such as
Vercel with the environment variables above set in its dashboard. The owner chooses the host and account; the
assistant does not create accounts or publish.

## 5. Known limitations of mainnet mode

* The Pools list shows the pools in `NEXT_PUBLIC_MAINNET_POOLS` (a rebuild adds one); an indexer is not built. Any bound pool opens by id (`/explorer?pool=<id>`) without a rebuild: the binding's creation time locates its `Initialize` event (a few block reads, about 6 s on the public RPC).
* *Your positions* scans the first 20,000 blocks (~5.5 h at 1 block/s) after pool creation in 100-block windows;
  later positions: enter the id (shown when minted, and on OKLink).
* Native-OKB pools are not supported; use WOKB.
* First mainnet use of the browser-wallet path happens at C4; rehearse on the fork with a real extension first
  (`REVIEW-GUIDE.md` §4).
