import Link from "next/link";
import type { ReactNode } from "react";
import { LandingCircuit } from "@/components/LandingCircuit";
import { linkButtonCls } from "@/components/styles";
import { Eyebrow } from "@/components/ui";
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
    <div className="flex flex-col gap-24">
      {/* hero */}
      <section className="relative grid grid-cols-1 gap-10 pt-2 lg:grid-cols-[1.05fr_1fr] lg:items-center lg:gap-14">
        <div aria-hidden className="trace-grid pointer-events-none absolute -inset-x-4 sm:-inset-x-6 -top-10 bottom-0 -z-10" />
        <div className="min-w-0">
          <Eyebrow className="mb-5">Uniswap v4 hook · TapeOut circuits · X Layer</Eyebrow>
          <h1 className="text-[40px] font-semibold leading-[1.02] tracking-[-0.035em] text-ink sm:text-[56px]">
            Define the rules.
            <br />
            <span className="text-signal">Let the circuit enforce them.</span>
          </h1>
          <p className="mt-6 max-w-xl text-[17px] leading-relaxed text-ink-2">
            Create independently verifiable trading policies for Uniswap v4 pools. Powered by TapeOut circuits. Enforced on X Layer.
          </p>
          <p className="mt-3 max-w-xl text-[15px] leading-relaxed text-ink-3">
            A policy is compiled to a NAND circuit, published once, and bound to the pool when the pool is created. The hook checks
            every swap against it with a read-only call. Anyone can regenerate the circuit from its parameters and compare it
            byte-for-byte with what is on-chain.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Link href="/studio?t=launchGuard" className={linkButtonCls.primary}>
              Configure a policy <span aria-hidden>→</span>
            </Link>
            <Link href="/inspect" className={linkButtonCls.secondary}>
              Verify a circuit
            </Link>
            <Link href="/explorer" className={linkButtonCls.secondary}>
              Browse pools
            </Link>
          </div>
        </div>
        <LandingCircuit />
      </section>

      {/* evidence */}
      <section aria-labelledby="evidence">
        <SectionHead id="evidence" eyebrow="Engineering evidence" title="What has been tested, and where">
          Every number below comes from this repository&apos;s test suites, run on a local fork of X Layer mainnet (block
          77,561,888). It is reproducible evidence, not an audit.
        </SectionHead>
        <dl className="grid grid-cols-2 gap-px overflow-hidden rounded-xl border border-rule bg-rule lg:grid-cols-4">
          <Evidence value="72" label="contract tests" detail="Foundry, against forked X Layer state: hook, binding, fail-closed paths, Uniswap periphery" />
          <Evidence value="46" label="unit tests" detail="TypeScript compiler byte-identical to the Solidity reference; encoding; liquidity maths" />
          <Evidence value="16" label="fork integration tests" detail="App code against the fork: circuit reads, publish and bind, and the official Uniswap v4 periphery" />
          <Evidence value="259,331" label="gas per policed swap" detail="42-gate Size Cap circuit, vs 120,938 for a configurable Solidity hook (local fork)" />
        </dl>
        <p className="mt-3 text-xs text-ink-3">
          The browser suite also drives the full flow on the fork: publish, bind and create the pool, add and remove liquidity,
          allowed and rejected swaps, through a signing browser wallet. Local fork results are not mainnet activity.
        </p>
      </section>

      {/* problem */}
      <section aria-labelledby="problem" className="grid grid-cols-1 gap-8 md:grid-cols-[1fr_2fr]">
        <SectionHead id="problem" eyebrow="The problem" title="Launch rules are hard to check" compact />
        <div className="space-y-4 text-[15px] leading-relaxed text-ink-2">
          <p>
            Token launches attract bots that buy the first blocks in size. Launch teams respond with rules: per-swap caps,
            launch windows, direction limits. Those rules usually live in a platform&apos;s settings or in a bespoke contract.
            A trader rarely knows what the rule really is, or whether someone can change it in the middle of the launch.
          </p>
          <p>
            CircuitPolicy makes the rule a published object: one immutable binding per pool, readable on-chain, and
            reproducible by anyone from a short list of parameters. A size cap limits how much one swap can move. It does not
            stop every form of sniping or manipulation: many small swaps, or many addresses, still get through.
          </p>
        </div>
      </section>

      {/* workflow */}
      <section aria-labelledby="how">
        <SectionHead id="how" eyebrow="How it works" title="From parameters to enforcement in four steps" />
        <ol className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-4">
          {[
            ["Configure", "Pick a template and set its limits in token units. The Studio shows the exact rule in plain language.", "/studio"],
            ["Compile & publish", "The browser compiles the policy to a NAND netlist and publishes it with tapeout() on your TapeOut processor.", "/publish"],
            ["Bind & create", "One call to the shared hook stores the binding and creates the pool. Nobody, including you, can rebind it.", "/publish"],
            ["Enforce & verify", "Every swap is checked by a STATICCALL to the circuit. Anyone can recompile the template and compare bytes.", "/inspect"],
          ].map(([t, d, href], i) => (
            <li key={t} className="relative flex flex-col rounded-xl border border-rule bg-surface p-5">
              <div className="flex items-center gap-3">
                <span className="flex h-7 w-7 items-center justify-center rounded-full border border-signal-line font-mono text-xs text-signal">{i + 1}</span>
                <span aria-hidden className="h-px flex-1 bg-rule" />
              </div>
              <p className="mt-4 font-semibold text-ink">{t}</p>
              <p className="mt-1.5 flex-1 text-sm leading-relaxed text-ink-2">{d}</p>
              <Link href={href} className="mt-4 text-xs text-ink-3 underline-offset-2 hover:text-signal hover:underline">
                Open {href.slice(1)} →
              </Link>
            </li>
          ))}
        </ol>
      </section>

      {/* templates */}
      <section aria-labelledby="templates">
        <SectionHead id="templates" eyebrow="Templates" title="Three policies, each a real circuit">
          Gate counts are for the example parameters; the Studio compiles your own values live.
        </SectionHead>
        <div className="grid grid-cols-1 gap-3 md:grid-cols-3">
          {TEMPLATE_CARDS.map((t) => (
            <Link
              key={t.id}
              href={`/studio?t=${t.id}`}
              className="group flex flex-col rounded-xl border border-rule bg-surface p-5 transition-colors hover:border-signal-line"
            >
              <div className="flex items-center justify-between">
                <p className="font-semibold text-ink">{t.name}</p>
                <span className="num font-mono text-xs text-ink-3">{t.gates} NAND</span>
              </div>
              <p className="mt-2 text-sm leading-relaxed text-ink-2">{t.rule}</p>
              <p className="mt-4 font-mono text-[11px] text-ink-3">inputs: {t.inputs}</p>
              <p className="mt-1 text-xs text-ink-3">{t.fit}</p>
              <span className="mt-4 text-sm text-signal opacity-80 group-hover:opacity-100">Configure →</span>
            </Link>
          ))}
        </div>
      </section>

      {/* use cases */}
      <section aria-labelledby="who" className="grid grid-cols-1 gap-8 md:grid-cols-[1fr_2fr]">
        <SectionHead id="who" eyebrow="Who it is for" title="Use cases" compact />
        <dl className="grid grid-cols-1 gap-x-8 gap-y-6 text-[15px] sm:grid-cols-2">
          {[
            ["Token launch teams", "Commit to a launch rule in public, before trading opens, without writing or auditing a new contract."],
            ["Launchpads on X Layer", "Offer configurable, checkable launch rules from one shared hook."],
            ["Traders", "See the exact rule, who bound it and when, and verify it yourself in the browser or with Foundry."],
            ["Pool creators generally", "Any per-swap rule that fits a 34-bit input and a 1,000-gate budget uses the same mechanism."],
          ].map(([t, d]) => (
            <div key={t} className="border-l border-rule pl-4">
              <dt className="font-semibold text-ink">{t}</dt>
              <dd className="mt-1 text-sm leading-relaxed text-ink-2">{d}</dd>
            </div>
          ))}
        </dl>
      </section>

      {/* differentiation */}
      <section aria-labelledby="why">
        <SectionHead id="why" eyebrow="Compared with a configurable Solidity hook" title="What is different, and what it costs">
          A well-written configurable Solidity hook can also serve many pools with different parameters and also be immutable.
          The difference is where the rule&apos;s logic lives and how it is checked.
        </SectionHead>
        <div className="relative overflow-x-auto rounded-xl border border-rule">
          <table className="w-full min-w-[640px] text-left text-sm">
            <caption className="sr-only">CircuitPolicy compared with a configurable Solidity hook</caption>
            <thead className="bg-sunken font-mono text-[11px] uppercase tracking-wider text-ink-3">
              <tr>
                <th scope="col" className="px-4 py-3 font-medium"> </th>
                <th scope="col" className="px-4 py-3 font-medium text-signal">CircuitPolicy</th>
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
        <p className="mt-3 text-xs text-ink-3">
          The circuit evaluation costs roughly 1,000× the gas of the same comparison in Solidity; on X Layer that is still a
          fraction of a cent. Publishing a circuit cost 0.0013 OKB plus BEM for gates.
        </p>
      </section>

      {/* trust */}
      <section aria-labelledby="trust" className="grid grid-cols-1 gap-8 md:grid-cols-[1fr_2fr]">
        <SectionHead id="trust" eyebrow="Security disclosures" title="Trust assumptions" compact />
        <ul className="space-y-3 text-[15px] leading-relaxed text-ink-2">
          <Disclosure tone="warn">
            <strong className="text-ink">Nothing here has been audited.</strong>{" "}
            {MAINNET_HOOK
              ? `The hook is deployed on X Layer mainnet at ${MAINNET_HOOK} as a small, unaudited demonstration; keep any liquidity at demonstration size.`
              : "The hook is not deployed on X Layer mainnet; the demo runs on a local fork."}
          </Disclosure>
          <Disclosure>
            The TapeOut factory is an upgradeable proxy owned by a 3-of-5 Safe. It answers <code className="font-mono text-sm text-ink">isCPU</code>,
            which the hook uses when a policy is bound.
          </Disclosure>
          <Disclosure>
            Deployed processors point to a beacon whose owner is the zero address, so their logic appears frozen. This is
            bytecode-level evidence; the source is not verified.
          </Disclosure>
          <Disclosure>
            The hook has no owner and no setters. A binding cannot change after the pool is created. Anyone can be the first to
            create a given pool key, so traders should check the recorded creator.
          </Disclosure>
          <Disclosure>
            Matching circuit bytes proves the on-chain rule is the rule described. It says nothing about the token, the pool&apos;s
            liquidity, or the price.
          </Disclosure>
        </ul>
      </section>

      {/* final CTA */}
      <section className="rounded-2xl border border-rule bg-surface px-6 py-10 text-center sm:px-10">
        <h2 className="text-2xl font-semibold tracking-tight text-ink sm:text-3xl">Write the rule once. Let anyone check it.</h2>
        <p className="mx-auto mt-3 max-w-xl text-[15px] text-ink-2">
          Configure a policy, simulate it against real swap conditions, then publish and bind it on the local fork.
        </p>
        <div className="mt-6 flex flex-wrap justify-center gap-3">
          <Link href="/studio?t=launchGuard" className={linkButtonCls.primary}>
            Open the Policy Studio <span aria-hidden>→</span>
          </Link>
          <Link href="/simulate" className={linkButtonCls.secondary}>
            Run the simulator
          </Link>
        </div>
      </section>
    </div>
  );
}

function SectionHead({ id, eyebrow, title, children, compact }: { id: string; eyebrow: string; title: string; children?: ReactNode; compact?: boolean }) {
  return (
    <div className={compact ? "" : "mb-8 max-w-2xl"}>
      <Eyebrow className="mb-3">{eyebrow}</Eyebrow>
      <h2 id={id} className="text-2xl font-semibold tracking-[-0.02em] text-ink sm:text-[28px]">
        {title}
      </h2>
      {children && <p className="mt-3 text-[15px] leading-relaxed text-ink-2">{children}</p>}
    </div>
  );
}

function Evidence({ value, label, detail }: { value: string; label: string; detail: string }) {
  return (
    <div className="flex flex-col bg-surface p-5">
      <dt className="order-2 mt-1 text-sm font-medium text-ink">{label}</dt>
      <dd className="order-1 num font-mono text-3xl font-medium tracking-tight text-signal">{value}</dd>
      <dd className="order-3 mt-2 text-xs leading-relaxed text-ink-3">{detail}</dd>
    </div>
  );
}

function Row({ k, a, b, children }: { k: string; a?: ReactNode; b?: ReactNode; children?: ReactNode }) {
  return (
    <tr>
      <th scope="row" className="px-4 py-3 align-top font-medium text-ink">
        {k}
      </th>
      {children ? (
        <td colSpan={2} className="px-4 py-3 align-top">
          {children}
        </td>
      ) : (
        <>
          <td className="num px-4 py-3 align-top text-ink">{a}</td>
          <td className="num px-4 py-3 align-top">{b}</td>
        </>
      )}
    </tr>
  );
}

function Disclosure({ children, tone }: { children: ReactNode; tone?: "warn" }) {
  return (
    <li className="flex gap-3">
      <span aria-hidden className={`mt-2 h-1.5 w-1.5 shrink-0 rounded-full ${tone === "warn" ? "bg-amber" : "bg-ink-3"}`} />
      <span>{children}</span>
    </li>
  );
}
