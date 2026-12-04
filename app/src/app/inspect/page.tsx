"use client";

import { Suspense, useEffect, useState } from "react";
import { isAddress, type Address } from "viem";
import { CircuitDiagram } from "@/components/CircuitDiagram";
import { PolicyEditor } from "@/components/PolicyEditor";
import { Badge, Button, Card, Hash, KV, Mono, Notice, PageHeader, inputCls } from "@/components/ui";
import { explorerAddress, KNOWN_PROCESSORS } from "@/lib/chains";
import { bytesEqual, firstDifferentGate, netlistHash, netlistHex } from "@/lib/netlist";
import { readCircuit, type OnchainCircuit } from "@/lib/onchain";
import { describe, TEMPLATES } from "@/lib/policy";
import { usePolicyQuery } from "@/lib/usePolicyQuery";
import { useWallet } from "@/lib/wallet";

export default function InspectPage() {
  return (
    <>
      <PageHeader eyebrow="Circuit Inspector" title="Check a published circuit yourself">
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

function Inspector() {
  const { cfg, setCfg, issues, compiled, sp } = usePolicyQuery();
  const { network } = useWallet();
  const [processor, setProcessor] = useState(sp?.get("processor") ?? "");
  const [circuitId, setCircuitId] = useState(sp?.get("circuit") ?? "");
  const [state, setState] = useState<{ busy?: boolean; error?: string; c?: OnchainCircuit }>({});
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

  useEffect(() => {
    if (sp?.get("processor") && sp?.get("circuit")) load(sp.get("processor")!, sp.get("circuit")!);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [network.key]);

  const c = state.c;
  const match = c && compiled ? bytesEqual(c.netlist, compiled.netlist) && c.nIn === compiled.nIn && c.nOut === 1 : undefined;
  const hookCompatible = c ? c.nOut === 1 && c.nState === 0 && c.nIn > 0 && c.nIn <= 34 && c.gates > 0 && c.gates <= 1000 : undefined;

  return (
    <div className="flex flex-col gap-6">
      <Card title={`Circuit on ${network.label}`}>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_140px_auto]">
          <input aria-label="Processor address" placeholder="Processor (circuits contract) 0x…" className={inputCls} value={processor} onChange={(e) => setProcessor(e.target.value.trim())} data-testid="insp-processor" />
          <input aria-label="Circuit id" placeholder="Circuit id" className={inputCls} value={circuitId} onChange={(e) => setCircuitId(e.target.value.trim())} data-testid="insp-circuit" />
          <Button onClick={() => load()} disabled={state.busy} data-testid="insp-load">
            {state.busy ? "Reading…" : "Read circuit"}
          </Button>
        </div>
        {!network.isLocal && (
          <p className="mt-3 text-xs text-ink-3">
            Try a live third-party circuit:{" "}
            {KNOWN_PROCESSORS.map((k) => (
              <button
                key={k.address}
                className="mr-3 underline"
                onClick={() => {
                  setProcessor(k.address);
                  setCircuitId(String(k.circuit));
                  load(k.address, String(k.circuit));
                }}
              >
                {k.label}
              </button>
            ))}
          </p>
        )}
        {state.error && (
          <div className="mt-3">
            <Notice tone="fail">{state.error}</Notice>
          </div>
        )}
      </Card>

      {c && (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <Card title="On-chain data" aside={<Badge tone={network.isLocal ? "local" : "info"}>{network.isLocal ? "local fork read" : "live mainnet read"}</Badge>}>
            <KV
              rows={[
                ["Processor", <Hash key="p" value={c.processor} href={explorerAddress(network, c.processor)} />],
                ["Circuit ID", <span key="i" className="num">{c.circuitId.toString()}</span>],
                ["Publication", <Badge key="pub" tone="pass">published</Badge>],
                ["Circuit owner", c.owner ? <Hash key="o" value={c.owner} href={explorerAddress(network, c.owner)} /> : "—"],
                ["Inputs", <span key="n" className="num">{c.nIn}</span>],
                ["Outputs", <span key="o2" className="num">{c.nOut}</span>],
                ["State bits", <span key="s" className="num">{c.nState}</span>],
                ["Gates", <span key="g" className="num" data-testid="insp-gates">{c.gates}</span>],
                ["Netlist hash", <Hash key="h" value={c.netlistHash} />],
              ]}
            />
            {c.nOut === 1 && c.gates <= 1500 && (
              <div className="mt-5">
                <CircuitDiagram netlist={c.netlist} nIn={c.nIn} height={260} />
              </div>
            )}
            <details className="mt-4">
              <summary className="cursor-pointer text-xs text-ink-2">Netlist bytes ({c.netlist.length})</summary>
              <pre className="hex-wrap mt-2 max-h-48 overflow-auto whitespace-pre-wrap rounded bg-sunken p-3 font-mono text-[11px] text-ink-2">{netlistHex(c.netlist)}</pre>
            </details>
          </Card>

          <div className="flex flex-col gap-6">
            <Card title="Verification">
              <ul className="space-y-2.5 text-sm" data-testid="verification">
                <Check ok={c.isTapeOutProcessor} label="Processor is recognised by the TapeOut factory (isCPU)" />
                <Check ok={!!hookCompatible} label="Usable as a pool policy: 1 output, no state, ≤ 34 inputs, ≤ 1,000 gates" />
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
              {match && (
                <div className="mt-4 rounded-md bg-signal-soft p-3 text-sm text-signal">
                  <p className="font-semibold">Verified rule</p>
                  {describe(cfg).slice(0, 2).map((t, i) => (
                    <p key={i} className="mt-1">
                      {t}
                    </p>
                  ))}
                </div>
              )}
              <p className="mt-4 text-xs leading-relaxed text-ink-3">
                Reproduce outside the browser: <Mono>cast call {c.processor.slice(0, 8)}… &quot;netlist(uint256)&quot; {c.circuitId.toString()}</Mono> and
                compare with the output of <Mono>forge test --match-test test_p5_09</Mono> for the same parameters.
              </p>
            </Card>
            <Card title="Expected policy">
              {!hasExpected && <p className="mb-3 text-xs text-ink-3">Set the template and parameters you were told this circuit implements.</p>}
              <PolicyEditor cfg={cfg} onChange={setCfg} issues={issues} />
              {compiled && (
                <p className="mt-3 text-xs text-ink-3">
                  Regenerated: <span className="num">{compiled.gates}</span> gates, hash <Mono>{netlistHash(compiled.netlist).slice(0, 18)}…</Mono>
                </p>
              )}
            </Card>
          </div>
        </div>
      )}
    </div>
  );
}

function Check({ ok, label, testId }: { ok: boolean; label: string; testId?: string }) {
  return (
    <li className="flex gap-2" data-testid={testId} data-ok={ok}>
      <span aria-hidden className={ok ? "text-signal" : "text-reject"}>
        {ok ? "✓" : "✕"}
      </span>
      <span className={ok ? "text-ink" : "text-reject"}>
        <span className="sr-only">{ok ? "Pass: " : "Fail: "}</span>
        {label}
      </span>
    </li>
  );
}
