"use client";

import Link from "next/link";
import { Suspense } from "react";
import { CircuitDiagram } from "@/components/CircuitDiagram";
import { PolicyEditor } from "@/components/PolicyEditor";
import { Card, Hash, KV, Notice, PageHeader } from "@/components/ui";
import { netlistHash, netlistHex } from "@/lib/netlist";
import { describe, TEMPLATES } from "@/lib/policy";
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
  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
      <Card title="Parameters">
        <PolicyEditor cfg={cfg} onChange={setCfg} issues={issues} />
      </Card>

      <div className="flex flex-col gap-6">
        <Card title="Policy, in words" aside={<span className="text-xs text-ink-3">{TEMPLATES[cfg.params.template].name}</span>}>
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
        </Card>

        {compiled && (
          <Card title="Compiled circuit" aside={<span className="text-xs text-ink-3">compiled locally · not yet published</span>}>
            <KV
              rows={[
                ["Inputs", <span key="i" className="num">{compiled.nIn} bits — {TEMPLATES[cfg.params.template].inputs.join(", ")}</span>],
                ["Outputs", "1 bit — 1 allows the swap, 0 rejects it"],
                ["Gates", <span key="g" className="num" data-testid="gate-count">{compiled.gates} NAND</span>],
                ["Netlist hash", <Hash key="h" value={netlistHash(compiled.netlist)} />],
                ["Netlist size", <span key="s" className="num">{compiled.netlist.length} bytes</span>],
              ]}
            />
            <div className="mt-5">
              <CircuitDiagram netlist={compiled.netlist} nIn={compiled.nIn} />
            </div>
            <details className="mt-4">
              <summary className="cursor-pointer text-xs text-ink-2">Netlist bytes</summary>
              <pre className="hex-wrap mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-sunken p-3 font-mono text-[11px] text-ink-2">{netlistHex(compiled.netlist)}</pre>
            </details>
            <div className="mt-5 flex flex-wrap gap-2">
              <Link href={`/simulate?${query}`} className="rounded-md border border-rule-strong bg-surface px-3.5 py-2 text-sm font-medium hover:bg-sunken" data-testid="to-simulate">
                Simulate swaps
              </Link>
              <Link href={`/publish?${query}`} className="rounded-md bg-ink px-3.5 py-2 text-sm font-medium text-paper hover:bg-ink-2" data-testid="to-publish">
                Publish &amp; bind
              </Link>
            </div>
          </Card>
        )}
      </div>
    </div>
  );
}
