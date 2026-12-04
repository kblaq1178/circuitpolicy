"use client";

import { Suspense, useEffect, useMemo, useState } from "react";
import { isAddress, type Address } from "viem";
import { CircuitDiagram } from "@/components/CircuitDiagram";
import { PolicyEditor } from "@/components/PolicyEditor";
import { Badge, Button, Card, Hash, KV, Mono, Notice, PageHeader, Stat, cx, inputCls } from "@/components/ui";
import { explorerAddress, KNOWN_PROCESSORS } from "@/lib/chains";
import { bytesEqual, firstDifferentGate, netlistHash, netlistHex } from "@/lib/netlist";
import { explainError, listPolicies, readCircuit, type OnchainCircuit } from "@/lib/onchain";
import { describe, TEMPLATES, type PolicyParams } from "@/lib/policy";
import { recognize } from "@/lib/recognize";
import { usePolicyQuery } from "@/lib/usePolicyQuery";
import { useHookAddress, useWallet } from "@/lib/wallet";

export default function InspectPage() {
  return (
    <>
      <PageHeader title="Check a published circuit yourself">
        Read a circuit straight from its TapeOut processor, then regenerate the policy from its template and compare
        the bytes. A match means the on-chain rule is exactly the rule described, with no trust in this app&apos;s server:
        the compiler runs in your browser and the data comes from the chain&apos;s RPC.
      </PageHeader>
      <Suspense fallback={<p className="text-sm text-ink-3">Loading…</p>}>
        <Inspector />
      </Suspense>
    </>
  );
}

function paramText(p: PolicyParams): string {
  if (p.template === "launchGuard") return `≤ ${p.kEarly.toLocaleString()} units for ${p.tMin.toLocaleString()} min, then ≤ ${p.kLate.toLocaleString()}`;
  if (p.template === "directionalCap") return `≤ ${p.k.toLocaleString()} units, exact-input ${p.zeroForOne ? "token0 → token1" : "token1 → token0"} only`;
  return `≤ ${p.k.toLocaleString()} units`;
}

function Inspector() {
  const { cfg, setCfg, issues, compiled, sp } = usePolicyQuery();
  const { network, local } = useWallet();
  const hook = useHookAddress();
  const [processor, setProcessor] = useState(sp?.get("processor") ?? "");
  const [circuitId, setCircuitId] = useState(sp?.get("circuit") ?? "");
  const [state, setState] = useState<{ busy?: boolean; error?: string; c?: OnchainCircuit }>({});
  const [demo, setDemo] = useState<{ busy?: boolean; msg?: string }>({});
  const hasExpected = !!sp?.get("t");

  const load = async (p = processor, id = circuitId) => {
    if (!isAddress(p)) return setState({ error: "Enter a valid processor address." });
    if (!/^\d+$/.test(id)) return setState({ error: "Enter a numeric circuit id." });
    setState({ busy: true });
    try {
      setState({ c: await readCircuit(network, p as Address, BigInt(id)) });
    } catch (e) {
      const m = e instanceof Error ? e.message : String(e);
      setState({ error: /no circuit/.test(m) ? `No circuit ${id} on this processor (${network.label}).` : `Could not read the circuit on ${network.label}: ${m.split("\n")[0]}` });
    }
  };
  const pick = (p: string, id: string) => {
    setProcessor(p);
    setCircuitId(id);
    load(p, id);
  };

  /** One click: the circuit bound to the first pool created through the hook on this network. */
  const loadPoolDemo = async () => {
    if (!hook) return;
    setDemo({ busy: true });
    try {
      const rows = await listPolicies(network, hook, network.isLocal && local ? BigInt(local.forkBlock) + 1n : 0n);
      if (!rows.length) return setDemo({ msg: `No pool has been created through the hook on ${network.label} yet.` });
      setDemo({});
      pick(rows[0].processor, rows[0].circuitId.toString());
    } catch (e) {
      setDemo({ msg: explainError(e) });
    }
  };

  useEffect(() => {
    if (sp?.get("processor") && sp?.get("circuit")) load(sp.get("processor")!, sp.get("circuit")!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network.key]);

  const c = state.c;
  const recognized = useMemo(() => (c ? recognize(c.netlist, c.nIn, c.nOut) : undefined), [c]);
  const match = c && compiled ? bytesEqual(c.netlist, compiled.netlist) && c.nIn === compiled.nIn && c.nOut === 1 : undefined;
  const hookCompatible = c ? c.nOut === 1 && c.nState === 0 && c.nIn > 0 && c.nIn <= 34 && c.gates > 0 && c.gates <= 1000 : undefined;
  const regenHash = compiled ? netlistHash(compiled.netlist) : undefined;

  return (
    <div className="flex flex-col gap-6">
      <Card title={`Look up a circuit on ${network.label}`} aside={<Badge tone={network.isLocal ? "local" : "info"}>{network.isLocal ? "local fork" : "live mainnet"}</Badge>}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px_auto]">
          <input aria-label="Processor address" placeholder="Processor (circuits contract) 0x…" className={inputCls} value={processor} onChange={(e) => setProcessor(e.target.value.trim())} data-testid="insp-processor" />
          <input aria-label="Circuit id" placeholder="Circuit id" className={inputCls} value={circuitId} onChange={(e) => setCircuitId(e.target.value.trim())} data-testid="insp-circuit" />
          <Button onClick={() => load()} disabled={state.busy} data-testid="insp-load">
            {state.busy ? "Reading…" : "Read circuit"}
          </Button>
        </div>
        {state.error && (
          <div className="mt-3">
            <Notice tone="fail">{state.error}</Notice>
          </div>
        )}
      </Card>

      {!c && !state.busy && (
        <section aria-labelledby="demo-h" className="rounded-xl border border-dashed border-rule-strong p-6">
          <h2 id="demo-h" className="text-sm font-semibold text-ink">
            Nothing loaded yet. Try a real circuit:
          </h2>
          <p className="mt-1 text-sm text-ink-3">Every option reads an existing circuit from {network.label}; nothing is simulated or sample data.</p>
          <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-3">
            {hook && (
              <button type="button" onClick={loadPoolDemo} disabled={demo.busy} className="rounded-lg border border-rule-strong bg-raised p-4 text-left transition-colors duration-150 hover:border-ink-3 disabled:opacity-60" data-testid="insp-demo-pool">
                <span className="block text-sm font-semibold text-ink">{demo.busy ? "Finding the pool…" : "A CircuitPolicy pool's circuit"}</span>
                <span className="mt-1 block text-xs text-ink-2">The circuit bound to the first pool created through the hook{network.isLocal ? " on the local fork" : ""}. Its template is recognised from the bytes.</span>
              </button>
            )}
            {KNOWN_PROCESSORS.map((k) => (
              <button key={k.address} type="button" onClick={() => pick(k.address, String(k.circuit))} className="rounded-lg border border-rule bg-surface p-4 text-left transition-colors hover:border-rule-strong">
                <span className="block text-sm font-semibold text-ink">{k.label}</span>
                <span className="mt-1 block text-xs text-ink-3">
                  A circuit someone else published on X Layer{network.isLocal ? " (present on the fork, which copies mainnet state)" : ""}. Not a trading policy.
                </span>
              </button>
            ))}
          </div>
          {demo.msg && <p className="mt-3 text-sm text-ink-3">{demo.msg}</p>}
        </section>
      )}

      {c && (
        // Two independent column stacks on desktop, so no panel stretches to its neighbour's height:
        // on-chain data + expected policy | verification + circuit. On narrow screens the stacks dissolve
        // (display: contents) and `order` sets the reading order: data, verification, circuit, policy.
        <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-2">
          <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-6">
          <Card className="order-1 lg:order-none" title="On-chain data" aside={<Badge tone={network.isLocal ? "local" : "info"}>{network.isLocal ? "local fork read" : "live mainnet read"}</Badge>}>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
              <Stat label="Gates" value={<span data-testid="insp-gates">{c.gates}</span>} />
              <Stat label="Inputs" value={c.nIn} />
              <Stat label="Outputs" value={c.nOut} />
              <Stat label="State bits" value={c.nState} />
            </div>
            <div className="mt-4">
              <KV
                rows={[
                  ["Network", network.label],
                  ["Processor", <Hash key="p" value={c.processor} href={explorerAddress(network, c.processor)} />],
                  ["Circuit ID", <span key="i" className="num">{c.circuitId.toString()}</span>],
                  ["Publication", <Badge key="pub" tone="pass">published</Badge>],
                  ["Circuit owner", c.owner ? <Hash key="o" value={c.owner} href={explorerAddress(network, c.owner)} /> : "—"],
                  ["Published hash", <Hash key="h" value={c.netlistHash} />],
                ]}
              />
            </div>
            <details className="mt-4 rounded-lg border border-rule px-3 py-2">
              <summary className="cursor-pointer text-xs text-ink-2 hover:text-ink">Netlist bytes ({c.netlist.length})</summary>
              <pre className="hex-wrap mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-sunken p-3 font-mono text-meta text-ink-2">{netlistHex(c.netlist)}</pre>
            </details>
          </Card>
          <Card className="order-4 lg:order-none" title="Expected policy">
            {!hasExpected && <p className="mb-3 text-xs text-ink-3">Set the template and parameters you were told this circuit implements.</p>}
            <PolicyEditor cfg={cfg} onChange={setCfg} issues={issues} />
            {compiled && (
              <p className="mt-3 text-xs text-ink-3">
                Regenerated: <span className="num">{compiled.gates}</span> gates, hash <Mono>{netlistHash(compiled.netlist).slice(0, 18)}…</Mono>
              </p>
            )}
          </Card>
          </div>

          <div className="contents lg:flex lg:min-w-0 lg:flex-col lg:gap-6">
            <Card className="order-2 lg:order-none" title="Verification">
              <ul className="space-y-2.5 text-sm" data-testid="verification">
                <Check ok={c.isTapeOutProcessor} label="Processor is recognised by the TapeOut factory (isCPU)" />
                <Check ok={!!hookCompatible} label="Usable as a pool policy: 1 output, no state, ≤ 34 inputs, ≤ 1,000 gates" />
                <li className="flex gap-2">
                  <span aria-hidden className={cx("font-mono", recognized ? "text-pass" : "text-ink-3")}>{recognized ? "✓" : "–"}</span>
                  <span className="min-w-0">
                    {recognized ? (
                      <>
                        <span className="text-ink">Recognised template: {TEMPLATES[recognized.template].name}</span>
                        <span className="num block text-xs text-ink-3">{paramText(recognized)}, recovered from the bytes alone</span>
                      </>
                    ) : (
                      <span className="text-ink-2">Not one of the three CircuitPolicy templates</span>
                    )}
                  </span>
                </li>
                {match === undefined ? (
                  <li className="text-ink-3">Choose the expected policy below to compare bytes.</li>
                ) : (
                  <Check
                    ok={match}
                    testId="netlist-match"
                    label={
                      match
                        ? `Byte-for-byte identical to ${TEMPLATES[cfg.params.template].name} regenerated in this browser`
                        : `Differs from the regenerated ${TEMPLATES[cfg.params.template].name}${compiled ? ` (first difference at gate ${firstDifferentGate(c.netlist, compiled.netlist)}; on-chain ${c.gates} gates vs ${compiled.gates})` : ""}`
                    }
                  />
                )}
              </ul>
              {regenHash && (
                <dl className="mt-4 grid grid-cols-[84px_minmax(0,1fr)] gap-x-3 gap-y-1.5 rounded-lg border border-rule bg-sunken p-3 text-xs">
                  <dt className="text-ink-3">Published</dt>
                  <dd className="hex-wrap font-mono text-ink-2">{c.netlistHash}</dd>
                  <dt className="text-ink-3">Regenerated</dt>
                  <dd className={cx("hex-wrap font-mono", match ? "text-pass" : "text-reject")}>{regenHash}</dd>
                </dl>
              )}
              {recognized && !match && (
                <Button variant="secondary" className="mt-3" onClick={() => setCfg({ ...cfg, params: recognized })} data-testid="insp-use-recognized">
                  Compare with the recognised parameters
                </Button>
              )}
              {match && (
                <div className="mt-4 rounded-lg border border-pass-line bg-pass-soft p-3 text-sm text-pass">
                  <p className="font-semibold">✓ Verified rule</p>
                  {describe(cfg).slice(0, 2).map((t, i) => (
                    <p key={i} className="mt-1 text-ink-2">
                      {t}
                    </p>
                  ))}
                </div>
              )}
              <p className="mt-4 rounded-lg border border-rule px-3 py-2 text-xs leading-relaxed text-ink-3">
                Matching bytes proves this circuit is exactly the stated template and parameters. It is not a security review of the
                processor, the hook, the tokens or any pool.
              </p>
              <p className="mt-3 text-xs leading-relaxed text-ink-3">
                Reproduce outside the browser: <Mono>cast call {c.processor.slice(0, 8)}… &quot;netlist(uint256)&quot; {c.circuitId.toString()}</Mono> and
                compare with the output of <Mono>forge test --match-test test_p5_09</Mono> for the same parameters.
              </p>
            </Card>
            {c.nOut === 1 && c.gates <= 1500 && (
              <div className="order-3 min-w-0 lg:order-none">
                <CircuitDiagram netlist={c.netlist} nIn={c.nIn} height={260} />
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
}

function Check({ ok, label, testId }: { ok: boolean; label: string; testId?: string }) {
  return (
    <li className="flex gap-2" data-testid={testId} data-ok={ok}>
      <span aria-hidden className={cx("font-mono", ok ? "text-pass" : "text-reject")}>
        {ok ? "✓" : "✕"}
      </span>
      <span className={ok ? "text-ink" : "text-reject"}>
        <span className="sr-only">{ok ? "Pass: " : "Fail: "}</span>
        {label}
      </span>
    </li>
  );
}
