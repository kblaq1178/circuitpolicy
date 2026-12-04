import Link from "next/link";
import { LandingCircuit } from "@/components/LandingCircuit";
import { MAINNET_HOOK } from "@/lib/chains";

export default function Home() {
  return (
    <div className="flex flex-col gap-20">
      <section className="grid grid-cols-1 gap-10 pt-4 lg:grid-cols-[1.1fr_1fr] lg:items-center">
        <div>
          <p className="mb-4 text-xs font-semibold uppercase tracking-[0.16em] text-ink-3">Uniswap v4 · TapeOut · X Layer</p>
          <h1 className="font-display text-4xl leading-[1.08] tracking-tight text-ink sm:text-5xl">
            Launch rules that traders can check for themselves.
          </h1>
          <p className="mt-5 max-w-xl text-[17px] leading-relaxed text-ink-2">
            CircuitPolicy lets a launch team bind a trading policy, such as “small swaps only for the first 15 minutes”, to a
            Uniswap v4 pool when the pool is created. The policy is a published TapeOut circuit. It cannot be swapped out
            later, and anyone can regenerate it from its parameters and compare it byte-for-byte with what is on-chain.
          </p>
          <div className="mt-7 flex flex-wrap gap-3">
            <Link href="/studio" className="rounded-md bg-ink px-4 py-2.5 text-sm font-medium text-paper hover:bg-ink-2">
              Configure a Launch Guard
            </Link>
            <Link href="/inspect" className="rounded-md border border-rule-strong bg-surface px-4 py-2.5 text-sm font-medium text-ink hover:bg-sunken">
              Verify an existing circuit
            </Link>
          </div>
        </div>
        <LandingCircuit />
      </section>

      <section aria-labelledby="problem" className="grid grid-cols-1 gap-8 border-t border-rule pt-12 md:grid-cols-3">
        <h2 id="problem" className="font-display text-2xl tracking-tight md:col-span-1">The problem</h2>
        <div className="space-y-4 text-[15px] leading-relaxed text-ink-2 md:col-span-2">
          <p>
            Token launches get sniped. Launch teams answer with anti-bot rules: per-swap caps, cooldown windows,
            direction limits. Today those rules are platform settings or bespoke hook contracts. A trader usually cannot
            tell what the rule really is, or whether whoever controls it can change it mid-launch.
          </p>
          <p>
            An immutable Solidity hook can make a rule fixed too, and we say so plainly. The cost is a new contract, and a
            new review, for every variation of every rule.
          </p>
        </div>
      </section>

      <section aria-labelledby="how" className="border-t border-rule pt-12">
        <h2 id="how" className="font-display text-2xl tracking-tight">How it works</h2>
        <ol className="mt-8 grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-rule bg-rule sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Configure", "Pick one of three templates (Size Cap, Directional Cap, Launch Guard) and set its limits in token units."],
            ["Compile & publish", "The app compiles the template into a NAND netlist and publishes it with tapeout() on your TapeOut processor."],
            ["Bind & create", "One call to the shared hook stores the binding and creates the pool. Nobody, including you, can rebind it."],
            ["Enforce & verify", "Every swap is checked by a read-only STATICCALL to the circuit. Anyone can recompile the template and match it to the on-chain netlist."],
          ].map(([t, d], i) => (
            <li key={t} className="bg-surface p-5">
              <p className="font-mono text-xs text-ink-3">0{i + 1}</p>
              <p className="mt-2 font-semibold text-ink">{t}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{d}</p>
            </li>
          ))}
        </ol>
      </section>

      <section aria-labelledby="who" className="grid grid-cols-1 gap-8 border-t border-rule pt-12 md:grid-cols-3">
        <h2 id="who" className="font-display text-2xl tracking-tight">Who it is for</h2>
        <dl className="grid grid-cols-1 gap-6 text-[15px] md:col-span-2 sm:grid-cols-2">
          <div>
            <dt className="font-semibold">Token launch teams</dt>
            <dd className="mt-1 text-ink-2">Commit to a launch rule in public, before trading opens, without writing or auditing a new contract.</dd>
          </div>
          <div>
            <dt className="font-semibold">Launchpads on X Layer</dt>
            <dd className="mt-1 text-ink-2">Offer configurable, verifiable launch rules from one shared hook rather than maintaining a hook per rule.</dd>
          </div>
          <div>
            <dt className="font-semibold">Traders</dt>
            <dd className="mt-1 text-ink-2">See the exact rule, who bound it and when, and verify it independently, in the browser or with Foundry.</dd>
          </div>
          <div>
            <dt className="font-semibold">Pool creators generally</dt>
            <dd className="mt-1 text-ink-2">The same mechanism works for any per-swap rule that fits a 34-bit input and a 1,000-gate budget.</dd>
          </div>
        </dl>
      </section>

      <section aria-labelledby="why" className="grid grid-cols-1 gap-8 border-t border-rule pt-12 md:grid-cols-3">
        <h2 id="why" className="font-display text-2xl tracking-tight">What is different, and what it costs</h2>
        <div className="grid grid-cols-1 gap-4 md:col-span-2 sm:grid-cols-2">
          {[
            ["One execution wrapper", "One reusable hook serves every pool. Each new rule is a circuit, not a new executable contract."],
            ["Restricted logic", "Circuits are stateless NAND netlists evaluated by STATICCALL: no calls, no storage, no funds. Failures reject the swap (fail-closed)."],
            ["Reproducible verification", "The template compiler is open. The app's TypeScript compiler is tested byte-for-byte against the Solidity reference."],
            ["Native TapeOut", "Circuits live on factory-recognised TapeOut processors on X Layer. The hook only accepts those processors."],
          ].map(([t, d]) => (
            <div key={t} className="rounded-lg border border-rule bg-surface p-5">
              <p className="font-semibold">{t}</p>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-2">{d}</p>
            </div>
          ))}
          <div className="rounded-lg border border-rule bg-sunken p-5 sm:col-span-2">
            <p className="font-semibold">Measured cost (local X Layer fork, block 77,561,888)</p>
            <p className="mt-1.5 text-sm leading-relaxed text-ink-2">
              A swap through a 42-gate size-cap circuit used <span className="num font-medium text-ink">259,331</span> gas,
              against <span className="num">120,938</span> for a configurable Solidity hook. At 0.02 gwei and
              OKB = $85.60 that is about <span className="num font-medium text-ink">$0.0004</span> per swap. Publishing a circuit
              cost 0.0013 OKB plus BEM for gates. The circuit evaluation itself costs about 1,000× more gas than the same check in Solidity; on X Layer that
              is still a fraction of a cent.
            </p>
          </div>
        </div>
      </section>

      <section aria-labelledby="trust" className="grid grid-cols-1 gap-8 border-t border-rule pt-12 md:grid-cols-3">
        <h2 id="trust" className="font-display text-2xl tracking-tight">Trust assumptions</h2>
        <ul className="list-disc space-y-2 pl-5 text-[15px] leading-relaxed text-ink-2 md:col-span-2">
          <li>The TapeOut factory is an upgradeable proxy owned by a 3-of-5 Safe. It answers <code className="font-mono text-sm">isCPU</code>, which the hook uses when a policy is bound.</li>
          <li>Deployed processors point to a beacon whose owner is the zero address, so their logic appears frozen. This is bytecode-level evidence; the source is not verified.</li>
          <li>The hook has no owner and no setters. A binding cannot change after the pool is created. Anyone can be the first to create a given pool key, so traders should check the recorded creator.</li>
          <li>
            Nothing here has been audited.{" "}
            {MAINNET_HOOK
              ? `The hook is deployed on X Layer mainnet at ${MAINNET_HOOK} as a small, unaudited demonstration; keep any liquidity at demonstration size.`
              : "The hook is not deployed on X Layer mainnet; the demo runs on a local fork."}
          </li>
        </ul>
      </section>
    </div>
  );
}
