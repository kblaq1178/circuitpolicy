"use client";

import Link from "next/link";
import { Suspense } from "react";
import { CircuitDiagram } from "@/components/CircuitDiagram";
import { PolicyEditor, capBoth } from "@/components/PolicyEditor";
import { Badge, Card, Hash, Notice, PageHeader, Stat, cx, linkButtonCls } from "@/components/ui";
import { bytesToHex } from "viem";
import { netlistHash, netlistHex } from "@/lib/netlist";
import { describe, encodeInput, TEMPLATES, type PolicyConfig } from "@/lib/policy";
import { usePolicyQuery } from "@/lib/usePolicyQuery";

export default function StudioPage() {
  return (
    <>
      <PageHeader eyebrow="Policy Studio" title="Configure a trading policy">
        Choose a template and its limits. The app compiles it into a TapeOut NAND netlist in your browser. The same
        parameters always produce the same bytes, which is what makes the policy independently verifiable.
      </PageHeader>
      <Suspense fallback={<p className="text-sm text-ink-3">Loading…</p>}>
        <Studio />
      </Suspense>
    </>
  );
}

function Studio() {
  const { cfg, setCfg, issues, compiled, query } = usePolicyQuery();
  const text = issues.length ? [] : describe(cfg);
  const tpl = TEMPLATES[cfg.params.template];
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <Card title="Parameters" aside={<span className="font-mono text-[11px] text-ink-3">{tpl.name}</span>}>
        <PolicyEditor cfg={cfg} onChange={setCfg} issues={issues} />
      </Card>

      <div className="flex min-w-0 flex-col gap-6">
        {/* persistent actions: a bottom bar on phones and tablets, the top of this column on desktop */}
        <div className="fixed inset-x-0 bottom-0 z-30 border-t border-rule bg-paper/95 px-4 py-3 backdrop-blur-md lg:static lg:z-auto lg:rounded-xl lg:border lg:bg-surface lg:px-5 lg:py-3.5 lg:backdrop-blur-none">
          <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2">
            <div className="flex min-w-0 items-center gap-2 text-sm">
              {compiled ? <Badge tone="pass">✓ compiled</Badge> : <Badge tone="fail">✕ not compiled</Badge>}
              <span className="hidden truncate text-ink-3 sm:inline">{compiled ? "in this browser · not yet published" : "fix the highlighted fields"}</span>
            </div>
            <div className="ml-auto flex gap-2">
              <Link
                href={`/simulate?${query}`}
                aria-disabled={!compiled}
                className={cx(linkButtonCls.secondary, "min-h-9 px-3.5 py-2", !compiled && "pointer-events-none opacity-40")}
                data-testid="to-simulate"
              >
                Simulate swaps
              </Link>
              <Link
                href={`/publish?${query}`}
                aria-disabled={!compiled}
                className={cx(linkButtonCls.primary, "min-h-9 px-3.5 py-2", !compiled && "pointer-events-none opacity-40")}
                data-testid="to-publish"
              >
                Publish &amp; bind
              </Link>
            </div>
          </div>
        </div>

        <Card title="Policy, in words">
          {issues.length ? (
            <Notice tone="fail" title="Fix the highlighted fields">
              <ul className="list-disc pl-4">
                {issues.map((i) => (
                  <li key={i.field + i.message}>{i.message}</li>
                ))}
              </ul>
            </Notice>
          ) : (
            <div className="space-y-2 text-[15px] leading-relaxed" data-testid="policy-description">
              {text.map((t, i) => (
                <p key={i} className={i === 0 ? "text-ink" : "text-sm text-ink-2"}>
                  {t}
                </p>
              ))}
              <p className="text-sm text-ink-2">Once bound at pool creation, this rule cannot be changed by anyone, including the pool creator.</p>
            </div>
          )}
          {!issues.length && cfg.params.template === "launchGuard" && <Timeline cfg={cfg} />}
        </Card>

        {compiled && (
          <Card title="Compiled circuit" aside={<span className="font-mono text-[11px] text-ink-3">deterministic · {tpl.nIn}-bit input</span>}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="Gates" value={<span data-testid="gate-count">{compiled.gates} NAND</span>} />
              <Stat label="Inputs" value={`${compiled.nIn} bits`} />
              <Stat label="Outputs" value="1 bit" />
              <Stat label="Netlist" value={`${compiled.netlist.length} B`} />
            </div>
            <div className="mt-4 flex flex-wrap items-center gap-2 text-sm">
              <span className="text-ink-3">Netlist hash</span>
              <Hash value={netlistHash(compiled.netlist)} />
            </div>
            <div className="mt-5">
              <CircuitDiagram netlist={compiled.netlist} nIn={compiled.nIn} />
            </div>
            <details className="mt-4 rounded-lg border border-rule px-3 py-2">
              <summary className="cursor-pointer text-xs text-ink-2 hover:text-ink">Input encoding</summary>
              <ul className="mt-2 space-y-1 text-xs text-ink-3">
                {tpl.inputs.map((s) => (
                  <li key={s} className="font-mono">
                    {s}
                  </li>
                ))}
                <li>
                  Packed LSB-first into {Math.ceil(compiled.nIn / 8)} bytes, exactly as the hook builds them. Example, a swap of 50 units, exact-input
                  zeroForOne at minute 3: <span className="font-mono text-ink-2">{bytesToHex(encodeInput(50, true, true, 3, Math.ceil(compiled.nIn / 8)))}</span>
                </li>
                <li>Output: 1 allows the swap, 0 rejects it. A failed call also rejects (fail-closed).</li>
              </ul>
            </details>
            <details className="mt-2 rounded-lg border border-rule px-3 py-2">
              <summary className="cursor-pointer text-xs text-ink-2 hover:text-ink">Netlist bytes ({compiled.netlist.length})</summary>
              <pre className="hex-wrap mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-sunken p-3 font-mono text-[11px] text-ink-2">{netlistHex(compiled.netlist)}</pre>
            </details>
          </Card>
        )}
      </div>
    </div>
  );
}

/** Launch Guard timeline: the two caps over time, in units and in both tokens. */
function Timeline({ cfg }: { cfg: PolicyConfig }) {
  if (cfg.params.template !== "launchGuard") return null;
  const { kEarly, tMin, kLate } = cfg.params;
  const ratio = kLate > 0 ? Math.max(0.12, Math.min(1, kEarly / kLate)) : 1;
  return (
    <figure className="mt-5 rounded-lg border border-rule bg-sunken p-4" aria-label="Launch Guard timeline">
      <div className="flex h-20 items-end gap-1">
        <div className="flex h-full w-[38%] flex-col justify-end">
          <div className="rounded-t border border-b-0 border-amber-line bg-amber-soft" style={{ height: `${ratio * 100}%` }} />
        </div>
        <div className="flex h-full flex-1 flex-col justify-end">
          <div className="h-full rounded-t border border-b-0 border-signal-line bg-signal-soft" />
        </div>
      </div>
      <div className="h-px bg-rule-strong" />
      <div className="mt-1 flex font-mono text-[10.5px] text-ink-3">
        <span className="w-[38%]">min 0</span>
        <span className="flex-1">min {tMin.toLocaleString()} →</span>
      </div>
      <figcaption className="mt-3 grid grid-cols-1 gap-2 text-xs sm:grid-cols-2">
        <p>
          <span className="font-medium text-amber">Launch window</span>
          <span className="block text-ink-2">
            ≤ <span className="num">{kEarly.toLocaleString()}</span> units for {tMin.toLocaleString()} min
          </span>
          <span className="num block text-ink-3">{capBoth(kEarly, cfg)}</span>
        </p>
        <p>
          <span className="font-medium text-signal">After the window</span>
          <span className="block text-ink-2">
            ≤ <span className="num">{kLate.toLocaleString()}</span> units, permanently
          </span>
          <span className="num block text-ink-3">{capBoth(kLate, cfg)}</span>
        </p>
      </figcaption>
    </figure>
  );
}
