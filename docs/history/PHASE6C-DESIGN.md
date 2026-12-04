# Phase 6C — design and UI/UX refinement

> **Historical record.** Written during development, before the X Layer mainnet deployment of 2026-12-04, and kept
> unchanged as history. Statements such as "nothing is deployed" describe that time. The current deployment is in
> the [README](../../README.md#x-layer-mainnet-deployment) and [`deployments/mainnet/`](../../deployments/mainnet/).


Local only. Nothing deployed, nothing pushed, no funds spent. Checkpoint before editing: tag `phase6c-before-design`. Screenshots: `docs/screenshots/before/` (1440, 390) and `docs/screenshots/after/` (360, 390, 412,
768, 1024, 1440), captured with `app/scripts/screenshots.mjs` against the local fork.

## Design rationale

* **One system, semantic tokens.** `globals.css` keeps the existing token names (paper, surface, ink, signal, reject,
  amber…) and re-maps them to the dark palette, so every component changed at once and no page carries its own
  colours. Obsidian `#0C100E` canvas, graphite `#151D19` surfaces (plus `raised` and `sunken`), off-white `#F4F5EF`
  text, sage `#85948C` secondary text, circuit lime `#C6F568` as the single accent, restrained coral `#F2907F` for
  rejection, amber for "local fork", a quiet blue for "live mainnet read". All hard-coded light hex values were
  removed from components; the circuit diagram's input lanes use four named data colours.
* **Lime means "allowed / verified / primary action".** It is always paired with ✓, a word, or a filled shape;
  coral is always paired with ✕. Colour is never the only signal.
* **Typography.** Geist for UI and headings (tight tracking, no serif), Geist Mono for hashes, eyebrows, badges and
  data. Tabular numerals everywhere numbers are compared.
* **Brand mark.** A NAND gate (two input pins, gate body, inverting bubble) on a lime tile: the primitive every
  policy compiles to. Used in the header and footer only.
* **Restraint.** No gradients beyond one faint masked trace grid behind the landing hero, no glassmorphism except the
  sticky header's blur, no crypto imagery, motion limited to colour transitions and disabled under
  `prefers-reduced-motion`. No new dependencies.

## What changed, page by page

| Area | Changes |
|---|---|
| Shell | Lime underline on the active nav item; network selector with a status dot (amber local, blue mainnet); wallet chip with connection dot (coral on wrong network); wallet menu closes on Escape / outside click; mobile menu with icon, 44 px targets and active state; amber LOCAL FORK / blue mainnet banner kept verbatim; footer with disclosures and nav. |
| Landing | Headline and positioning from the brief; interactive Launch Guard demo (real 141-gate netlist, sliders, large decision, condition list, live circuit); CTAs; engineering evidence (72 / 46 / 16 tests, measured gas, all labelled local fork, "not an audit"); problem (states plainly that a size cap does not stop all sniping or manipulation); four-step workflow; the three templates; use cases; comparison table with a configurable Solidity hook (which, it says, can also serve many pools and be immutable); security disclosures; final CTA. |
| Studio | Visual template cards; every cap shows its value in both tokens as you type; Launch Guard timeline; compiled / not-compiled state; metrics tiles; persistent actions (bottom bar on phones, top of the column on desktop); input encoding and netlist bytes behind disclosures. Token metadata check now shows *policy vs on-chain* side by side and changes nothing until "Apply on-chain symbols and decimals" is pressed; units and caps are never rewritten. |
| Simulator | Large allow/reject decision first; amount, normalised size, cap in force, minute; quick chips (½ cap, at cap, cap + 1 unit, 2× cap; creation / window − 1 / window ends / +1 day); local simulation vs read-only on-chain eval labelled separately. Semantics unchanged (same `deriveInput`, `simulate`, `explain`). |
| Circuit diagram | Dark rendering of the same topology; grouped input brackets and legend with bit ranges; lit wires/gates carry 1; output labelled "1 allow / 0 reject"; zoom 100–300 % with scroll-to-pan; `<desc>` text alternative; expandable gate list. |
| Inspector | Empty state with one-click real circuits (the first pool bound through the hook; two third-party TapeOut circuits); stats; recognised template recovered from bytes; published vs regenerated hash; byte-match outcome; explicit note that matching bytes is not a security review; arbitrary lookup kept. |
| Publish & Bind | Six stages with a progress rail: policy & assets → processor → circuit resources → publish & verify → bind & create → liquidity. Fees listed from contract reads (deploy fee, mint price, protocol fee, tape-out fee). Every disabled step says why. Decimal mismatch offers "Open the Studio with the on-chain decimals" (never silent). Irreversibility warnings on tape-out and bind. Transaction calls identical to before. |
| Pools | Pair symbols, pool id, fee, recognised policy with verification badge, creator, time, Trade / Inspect actions; open-by-id field; history bound disclosed (fork block locally; configured pools on mainnet); "no volume, TVL or price history" stated. |
| Pool detail, Trade, Liquidity | Breadcrumb; policy/fee/network badges and pool price in the header; larger amount field; policy pre-check tinted by outcome; local time control visually marked as local. Slippage, deadline, exact approvals, simulation and re-simulation before signing unchanged. |

## Not changed

Contracts, tests of contracts, `app/src/lib/*` (compiler, encoding, on-chain reads, Uniswap encoding, wallet),
transaction arguments, approvals, simulation and send logic. `git diff phase6c-before-design -- src test script
app/src/lib` is empty. Every e2e test id is preserved.

## Verification (2026-12-04, local fork, Windows)

| Check | Result |
|---|---|
| `npm run typecheck` | pass |
| `npm run lint` | 0 errors, 13 warnings (all pre-existing `set-state-in-effect` / `exhaustive-deps` patterns; the two this phase introduced were fixed) |
| `npm test` (unit) | 46 / 46 |
| `npm run build` | pass, all routes static |
| `npm run test:fork` | 16 / 16 |
| Playwright, full suite (desktop + Pixel 7) | 27 passed, 1 skipped (mobile-menu test on the desktop project, by design), 6.9 min; includes the complete configure → publish → bind → liquidity → allowed / rejected swap → time warp → inspect workflow and the Scope B browser-wallet flow |
| Overflow at 360 / 390 / 412 / 768 / 1024 / 1440 px, 7 pages | none (42 screenshots) |
| Contract / library diff vs `phase6c-before-design` | empty (`src`, `test`, `script`, `app/src/lib`) |
| Contract regression | not re-run: no Solidity or shared logic touched |

Accessibility: text tokens pass WCAG AA on every surface (computed ratios in `globals.css`); 2 px lime focus ring on all
interactive elements; skip link; `aria-current` on nav and progress; decisions announced with `role="status"` /
`aria-live`; ✓/✕ glyphs carry screen-reader text; circuit diagram has a `<desc>`; tables have captions and scoped
headers; mobile targets ≥ 44 px in the menu.

Performance: no new dependencies; Geist replaces three font families with two; no additional RPC polling. The pools
table reads symbols and circuit for at most 50 rows; the Inspector's pool demo uses the existing bounded event scan
only when clicked.

Known limitations: the circuit diagram pans by scrolling (no drag-to-pan); on phones the Simulator shows conditions
before the decision (single column); lint warnings above remain.
