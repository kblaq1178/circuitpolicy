import Link from "next/link";
import type { ReactNode } from "react";
import { LandingCircuit } from "@/components/LandingCircuit";
import { linkButtonCls } from "@/components/styles";
import { RevealObserver } from "@/components/RevealObserver";
import { MAINNET_HOOK } from "@/lib/chains";

const TEMPLATE_CARDS = [
  {
    id: "sizeCap",
    name: "Size Cap",
    gates: 42,
    rule: "Every swap's specified amount stays at or below a fixed cap.",
    inputs: "size",
    fit: "Pools that want a simple per-trade ceiling.",
  },
  {
    id: "directionalCap",
    name: "Directional Cap",
    gates: 46,
    rule: "Only exact-input swaps in one direction, each at or below a cap.",
    inputs: "size · direction · swap type",
    fit: "One-sided distribution or buy-only phases.",
  },
  {
    id: "launchGuard",
    name: "Launch Guard",
    gates: 141,
    rule: "Small swaps only during the launch window, then a larger cap.",
    inputs: "size · direction · type · minutes since creation",
    fit: "Token launches that want a published, time-boxed limit.",
  },
];

export default function Home() {
  return (
    <div className="flex flex-col">
      <RevealObserver />
      {/* hero: start-aligned copy beside the live circuit */}
      <section className="grid grid-cols-1 gap-10 lg:grid-cols-[minmax(0,1fr)_minmax(0,31rem)] lg:items-center lg:gap-12 xl:gap-16">
        <div className="min-w-0">
          <h1 className="text-display font-semibold tracking-[-0.04em] text-ink">
            Define the rules.
            <br />
            <span className="text-ink-3">Let the circuit enforce them.</span>
          </h1>
          <p className="mt-6 max-w-[34rem] text-lead text-ink-2">
            Verifiable trading policies for Uniswap v4 pools: compiled to a NAND circuit, published once on TapeOut, and checked on every
            swap on X Layer.
          </p>
          <div className="mt-8 flex flex-wrap items-center gap-x-7 gap-y-3">
            <Link href="/studio?t=launchGuard" className={linkButtonCls.primary}>
              Configure a policy <span aria-hidden className="nudge">→</span>
            </Link>
            <Link href="/inspect" className={linkButtonCls.text}>
              Verify a circuit <span aria-hidden className="nudge">→</span>
            </Link>
          </div>
          <p className="mt-10 max-w-[34rem] border-t border-rule pt-5 text-sm leading-relaxed text-ink-3">
            The hook evaluates the circuit with a read-only call. Anyone can regenerate the circuit from its parameters and compare it
            byte-for-byte with what is on-chain.
          </p>
        </div>
        <LandingCircuit />
      </section>

      {/* problem */}
      <section aria-labelledby="problem" className="mt-20 grid grid-cols-1 gap-x-16 gap-y-6 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <h2 id="problem" data-reveal="trace" className="text-h2 font-semibold tracking-[-0.03em] text-ink">
          Launch rules are hard to check.
        </h2>
        <div data-reveal="rise" className="max-w-[64ch] space-y-4 text-base leading-relaxed text-ink-2">
          <p>
            Token launches attract bots that buy the first blocks in size. Launch teams respond with rules: per-swap caps, launch windows,
            direction limits. Those rules usually live in a platform&apos;s settings or in a bespoke contract. A trader rarely knows what the
            rule really is, or whether someone can change it in the middle of the launch.
          </p>
          <p>
            CircuitPolicy makes the rule a published object: one immutable binding per pool, readable on-chain, and reproducible by anyone
            from a short list of parameters. A size cap limits how much one swap can move. It does not stop every form of sniping or
            manipulation: many small swaps, or many addresses, still get through.
          </p>
        </div>
      </section>

      {/* workflow */}
      <section aria-labelledby="how" className="mt-28">
        <SectionHead id="how" title="From parameters to enforcement in four steps" />
        <ol data-reveal="list" className="grid grid-cols-1 gap-x-8 gap-y-10 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Configure", "Pick a template and set its limits in token units. The Studio shows the exact rule in plain language.", "/studio", "Policy Studio"],
            ["Compile & publish", "The browser compiles the policy to a NAND netlist and publishes it with tapeout() on your TapeOut processor.", "/publish", "Publish & Bind"],
            ["Bind & create", "One call to the shared hook stores the binding and creates the pool. Nobody, including you, can rebind it.", "/publish", "Publish & Bind"],
            ["Enforce & verify", "Every swap is checked by a read-only STATICCALL to the circuit. Anyone can recompile the template and compare bytes.", "/inspect", "Circuit Inspector"],
          ].map(([t, d, href, dest], i) => (
            <li key={t} className="flex flex-col border-t border-rule-strong pt-5">
              <span className="num font-mono text-meta text-ink-3">{String(i + 1).padStart(2, "0")}</span>
              <h3 className="mt-3 text-[17px] font-semibold tracking-[-0.01em] text-ink">{t}</h3>
              <p className="mt-2 flex-1 text-sm leading-relaxed text-ink-2">{d}</p>
              <Link href={href} className="group mt-4 inline-flex min-h-9 items-center gap-1.5 self-start text-small text-ink-3 transition-colors duration-150 hover:text-ink">
                {dest} <span aria-hidden className="nudge">→</span>
              </Link>
            </li>
          ))}
        </ol>
      </section>

      {/* templates */}
      <section aria-labelledby="templates" className="mt-28">
        <SectionHead id="templates" title="Three policies, each a real circuit">
          Gate counts are for the example parameters; the Studio compiles your own values live.
        </SectionHead>
        <ul data-reveal="list" className="divide-y divide-rule border-y border-rule">
          {TEMPLATE_CARDS.map((t) => (
            <li key={t.id}>
              <Link
                href={`/studio?t=${t.id}`}
                className="group grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-x-6 gap-y-1.5 py-6 transition-colors duration-200 hover:bg-surface/60 md:grid-cols-[12rem_minmax(0,1fr)_7rem_auto] md:px-3"
              >
                <h3 className="text-[17px] font-semibold tracking-[-0.01em] text-ink">{t.name}</h3>
                <span className="num font-mono text-small text-ink-3 md:order-3 md:text-right">{t.gates} NAND</span>
                <div className="col-span-2 min-w-0 md:order-2 md:col-span-1">
                  <p className="text-[15px] leading-relaxed text-ink-2">{t.rule}</p>
                  <p className="mt-1 text-small text-ink-3">
                    {t.fit} <span className="text-ink-3">Inputs: {t.inputs}.</span>
                  </p>
                </div>
                <span className="col-span-2 inline-flex items-center gap-1.5 text-small font-medium text-ink-2 transition-colors group-hover:text-ink md:order-4 md:col-span-1">
                  Configure <span aria-hidden className="nudge">→</span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* evidence */}
      <section aria-labelledby="evidence" className="mt-28">
        <SectionHead id="evidence" title="What has been tested, and where">
          Every number below comes from this repository&apos;s test suites, run on a local fork of X Layer mainnet (block 77,561,888). It is
          reproducible evidence, not an audit.
        </SectionHead>
        <dl data-reveal="list" className="grid grid-cols-2 gap-x-8 gap-y-10 lg:grid-cols-4">
          <Evidence value="72" label="contract tests" detail="Foundry, against forked X Layer state: hook, binding, fail-closed paths, Uniswap periphery" />
          <Evidence value="46" label="unit tests" detail="TypeScript compiler byte-identical to the Solidity reference; encoding; liquidity maths" />
          <Evidence value="16" label="fork integration tests" detail="App code against the fork: circuit reads, publish and bind, and the official Uniswap v4 periphery" />
          <Evidence value="259,331" label="gas per policed swap" detail="A cost, not a score: 42-gate Size Cap circuit, vs 120,938 for a configurable Solidity hook (local fork)" />
        </dl>
        <p className="mt-8 max-w-[68ch] text-small text-ink-3">
          The browser suite also drives the full flow on the fork: publish, bind and create the pool, add and remove liquidity, allowed and
          rejected swaps, through a signing browser wallet. Local fork results are not mainnet activity.
        </p>
      </section>

      {/* differentiation */}
      <section aria-labelledby="why" className="mt-28">
        <SectionHead id="why" title="What is different from a configurable Solidity hook, and what it costs">
          A well-written configurable Solidity hook can also serve many pools with different parameters and also be immutable. The difference
          is where the rule&apos;s logic lives and how it is checked.
        </SectionHead>
        <div data-reveal="rise" className="relative overflow-x-auto rounded-xl border border-rule">
          <table className="w-full min-w-[640px] text-left text-sm">
            <caption className="sr-only">CircuitPolicy compared with a configurable Solidity hook</caption>
            <thead className="bg-sunken text-meta font-medium text-ink-3">
              <tr>
                <th scope="col" className="w-[22%] px-4 py-3 font-medium">
                  <span className="sr-only">Aspect</span>
                </th>
                <th scope="col" className="px-4 py-3 font-semibold text-ink">CircuitPolicy</th>
                <th scope="col" className="px-4 py-3 font-medium">Configurable Solidity hook</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-rule bg-surface text-ink-2">
              <Row k="New parameters" a="Compile and publish a new circuit; same hook" b="Store new parameters; same contract" />
              <Row k="New rule shape" a="A new circuit, if it fits 34 input bits and 1,000 gates; same hook" b="New or upgraded contract code, and its review" />
              <Row k="What a trader checks" a="The circuit bytes, regenerated from the template and compared" b="The contract source plus the stored parameters" />
              <Row k="Rule execution" a="Stateless NAND netlist via STATICCALL: no calls, storage or funds; any failure rejects" b="Arbitrary Solidity, as written" />
              <Row k="Gas per swap (measured, fork)" a="259,331" b="120,938" />
              <Row k="Cost per swap at 0.02 gwei" a="≈ $0.0004 (OKB = $85.60 at measurement)" b="≈ $0.0002" />
            </tbody>
          </table>
        </div>
        <p className="mt-4 max-w-[68ch] text-small text-ink-3">
          The circuit evaluation costs roughly 1,000× the gas of the same comparison in Solidity; on X Layer that is still a fraction of a
          cent. Publishing a circuit cost 0.0013 OKB plus BEM for gates.
        </p>
      </section>

      {/* use cases */}
      <section aria-labelledby="who" className="mt-28 grid grid-cols-1 gap-x-16 gap-y-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <h2 id="who" data-reveal="trace" className="text-h2 font-semibold tracking-[-0.03em] text-ink">
          Who it is for
        </h2>
        <dl data-reveal="list" className="grid grid-cols-1 gap-x-10 gap-y-7 sm:grid-cols-2">
          {[
            ["Token launch teams", "Commit to a launch rule in public, before trading opens, without writing or auditing a new contract."],
            ["Launchpads on X Layer", "Offer configurable, checkable launch rules from one shared hook."],
            ["Traders", "See the exact rule, who bound it and when, and verify it yourself in the browser or with Foundry."],
            ["Pool creators generally", "Any per-swap rule that fits a 34-bit input and a 1,000-gate budget uses the same mechanism."],
          ].map(([t, d]) => (
            <div key={t} className="border-t border-rule pt-4">
              <dt className="font-semibold text-ink">{t}</dt>
              <dd className="mt-1.5 text-sm leading-relaxed text-ink-2">{d}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* trust */}
      <section aria-labelledby="trust" className="mt-28 grid grid-cols-1 gap-x-16 gap-y-8 md:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)]">
        <h2 id="trust" data-reveal="trace" className="text-h2 font-semibold tracking-[-0.03em] text-ink">
          Trust assumptions
        </h2>
        <ul data-reveal="list" className="max-w-[64ch] space-y-4 text-[15px] leading-relaxed text-ink-2">
          <Disclosure strong>
            <strong className="text-ink">Nothing here has been audited.</strong>{" "}
            {MAINNET_HOOK ? (
              <>
                The hook is deployed on X Layer mainnet at <span className="hex-wrap font-mono text-[0.92em]">{MAINNET_HOOK}</span> as a small,
                unaudited demonstration; keep any liquidity at demonstration size.
              </>
            ) : (
              "The hook is not deployed on X Layer mainnet; the demo runs on a local fork."
            )}
          </Disclosure>
          <Disclosure>
            The TapeOut factory is an upgradeable proxy owned by a 3-of-5 Safe. It answers <code className="font-mono text-sm text-ink">isCPU</code>{" "}
            (&ldquo;is this a TapeOut processor?&rdquo;), which the hook uses when a policy is bound.
          </Disclosure>
          <Disclosure>
            Deployed processors point to a beacon whose owner is the zero address, so their logic appears frozen. This is bytecode-level
            evidence; the source is not verified.
          </Disclosure>
          <Disclosure>
            The hook has no owner and no setters. A binding cannot change after the pool is created. Anyone can be the first to create a given
            pool key, so traders should check the recorded creator.
          </Disclosure>
          <Disclosure>
            Matching circuit bytes proves the on-chain rule is the rule described. It says nothing about the token, the pool&apos;s liquidity, or
            the price.
          </Disclosure>
        </ul>
      </section>

      {/* final CTA */}
      <section className="mt-32 border-t border-rule-strong pt-14">
        <div data-reveal="rise" className="flex flex-col gap-8 md:flex-row md:items-end md:justify-between">
          <div className="max-w-2xl">
            <h2 className="text-h2 font-semibold tracking-[-0.03em] text-ink">Write the rule once. Let anyone check it.</h2>
            <p className="mt-4 text-base leading-relaxed text-ink-2">
              Configure a policy, simulate it against real swap conditions, then publish and bind it on the local fork.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-x-7 gap-y-3">
            <Link href="/studio?t=launchGuard" className={linkButtonCls.primary}>
              Open the Policy Studio <span aria-hidden className="nudge">→</span>
            </Link>
            <Link href="/simulate" className={linkButtonCls.text}>
              Run the simulator <span aria-hidden className="nudge">→</span>
            </Link>
          </div>
        </div>
      </section>
    </div>
  );
}

function SectionHead({ id, title, children }: { id: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-10 max-w-[44rem]">
      <h2 id={id} data-reveal="trace" className="text-h2 font-semibold tracking-[-0.03em] text-ink">
        {title}
      </h2>
      {children && (
        <p data-reveal="rise" className="mt-4 max-w-[64ch] text-base leading-relaxed text-ink-2">
          {children}
        </p>
      )}
    </div>
  );
}

function Evidence({ value, label, detail }: { value: string; label: string; detail: string }) {
  return (
    <div className="flex flex-col border-t border-rule-strong pt-5">
      <dt className="order-2 mt-2 text-sm font-medium text-ink">{label}</dt>
      <dd className="order-1 num text-[clamp(2rem,1.5rem+1.6vw,2.75rem)] font-semibold leading-none tracking-[-0.04em] text-ink">{value}</dd>
      <dd className="order-3 mt-2 text-small leading-relaxed text-ink-3">{detail}</dd>
    </div>
  );
}

function Row({ k, a, b }: { k: string; a: ReactNode; b: ReactNode }) {
  return (
    <tr>
      <th scope="row" className="px-4 py-3.5 align-top font-medium text-ink">
        {k}
      </th>
      <td className="num px-4 py-3.5 align-top text-ink">{a}</td>
      <td className="num px-4 py-3.5 align-top">{b}</td>
    </tr>
  );
}

function Disclosure({ children, strong }: { children: ReactNode; strong?: boolean }) {
  return (
    <li className="flex gap-3.5">
      <span aria-hidden className={`mt-[0.6em] h-1.5 w-1.5 shrink-0 rounded-full ${strong ? "bg-ink" : "bg-ink-3"}`} />
      <span className="min-w-0">{children}</span>
    </li>
  );
}
