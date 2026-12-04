"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { bytesToHex, isAddress, parseUnits, type Address } from "viem";
import { CircuitDiagram } from "@/components/CircuitDiagram";
import { Badge, Button, Card, Field, KV, Mono, Notice, PageHeader, Verdict, inputCls } from "@/components/ui";
import { bytesEqual, simulate } from "@/lib/netlist";
import { liveEval, readCircuit } from "@/lib/onchain";
import { deriveInput, describe, explain } from "@/lib/policy";
import { usePolicyQuery } from "@/lib/usePolicyQuery";
import { useWallet } from "@/lib/wallet";

export default function SimulatePage() {
  return (
    <>
      <PageHeader eyebrow="Policy Simulator" title="What would this policy do to a swap?">
        Enter swap conditions. The app derives the exact input bits the hook would send, runs the netlist locally, and
        explains the result. If the circuit is already published, you can also ask the TapeOut processor itself.
      </PageHeader>
      <Suspense fallback={<p className="text-sm text-ink-3">Loading…</p>}>
        <Simulator />
      </Suspense>
    </>
  );
}

function Simulator() {
  const { cfg, issues, compiled, query, sp } = usePolicyQuery();
  const { network } = useWallet();
  const [zeroForOne, setZf] = useState(true);
  const [exactInput, setEx] = useState(true);
  const [amount, setAmount] = useState("0.5");
  const [mins, setMins] = useState(0);
  const [processor, setProcessor] = useState(sp?.get("processor") ?? "");
  const [circuitId, setCircuitId] = useState(sp?.get("circuit") ?? "");
  const [live, setLive] = useState<{ out?: boolean; raw?: string; error?: string; netlistMatches?: boolean; busy?: boolean }>({});

  if (issues.length || !compiled) {
    return (
      <Notice tone="fail" title="The policy configuration is invalid">
        Fix it in the <Link className="underline" href={`/studio?${query}`}>Policy Studio</Link> first.
      </Notice>
    );
  }

  const specifiedIs0 = exactInput === zeroForOne;
  const specSide = specifiedIs0 ? cfg.token0 : cfg.token1;
  let amountRaw: bigint | undefined;
  let amountErr: string | undefined;
  try {
    if (!/^\d+(\.\d+)?$/.test(amount)) throw new Error();
    amountRaw = parseUnits(amount, specSide.decimals);
  } catch {
    amountErr = `Enter a non-negative amount with at most ${specSide.decimals} decimals.`;
  }

  const derived = amountRaw !== undefined ? deriveInput(cfg, { zeroForOne, exactInput, amountRaw, minutesSinceCreation: mins }, compiled.nIn) : undefined;
  const sim = derived ? simulate(compiled.netlist, compiled.nIn, 1, derived.bytes) : undefined;
  const ref = derived ? explain(cfg.params, derived.size, { zeroForOne, exactInput, minutesSinceCreation: mins }) : undefined;
  const local = sim?.outputs[0];

  const runLive = async () => {
    if (!derived) return;
    if (!isAddress(processor) || !/^\d+$/.test(circuitId)) return setLive({ error: "Enter a processor address and a circuit id." });
    setLive({ busy: true });
    try {
      const oc = await readCircuit(network, processor as Address, BigInt(circuitId));
      const out = await liveEval(network, processor as Address, BigInt(circuitId), derived.bytes);
      setLive({
        out: out.length === 1 ? out[0] === 1 : undefined,
        raw: bytesToHex(out).slice(2),
        netlistMatches: bytesEqual(oc.netlist, compiled.netlist) && oc.nIn === compiled.nIn,
      });
    } catch (e) {
      setLive({ error: e instanceof Error ? e.message.split("\n")[0] : String(e) });
    }
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
      <div className="flex flex-col gap-6">
        <Card title="Policy under test">
          <div className="space-y-1.5 text-sm text-ink-2">
            {describe(cfg).slice(0, 2).map((t, i) => (
              <p key={i}>{t}</p>
            ))}
          </div>
          <Link href={`/studio?${query}`} className="mt-3 inline-block text-xs text-ink-2 underline">
            Edit in Policy Studio
          </Link>
        </Card>
        <Card title="Swap conditions">
          <div className="grid grid-cols-1 gap-4">
            <Field label="Direction" htmlFor="sim-dir">
              <select id="sim-dir" className={inputCls} value={zeroForOne ? "1" : "0"} onChange={(e) => setZf(e.target.value === "1")} data-testid="sim-dir">
                <option value="1">
                  {cfg.token0.symbol} → {cfg.token1.symbol} (zeroForOne)
                </option>
                <option value="0">
                  {cfg.token1.symbol} → {cfg.token0.symbol}
                </option>
              </select>
            </Field>
            <Field label="Swap type" htmlFor="sim-type">
              <select id="sim-type" className={inputCls} value={exactInput ? "in" : "out"} onChange={(e) => setEx(e.target.value === "in")} data-testid="sim-type">
                <option value="in">Exact input (amount you pay is fixed)</option>
                <option value="out">Exact output (amount you receive is fixed)</option>
              </select>
            </Field>
            <Field label={`Specified amount, in ${specSide.symbol}`} htmlFor="sim-amt" error={amountErr} hint={`The ${exactInput ? "input" : "output"} token is ${specSide.symbol} for this swap.`}>
              <input id="sim-amt" data-testid="sim-amount" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value.trim())} aria-invalid={!!amountErr} />
            </Field>
            <Field label="Minutes since pool creation" htmlFor="sim-min" hint="Saturates at 65,535">
              <input id="sim-min" data-testid="sim-minutes" type="number" min={0} className={inputCls} value={mins} onChange={(e) => setMins(Math.max(0, Number(e.target.value) || 0))} />
            </Field>
          </div>
        </Card>
      </div>

      <div className="flex flex-col gap-6">
        <Card title="Local simulation" aside={<Badge tone="local">local · in this browser</Badge>}>
          {derived && sim && ref ? (
            <>
              <div className="mb-4 flex items-center gap-3">
                <span data-testid="local-verdict">
                  <Verdict allow={local} label={local ? "Swap allowed" : "Swap rejected"} />
                </span>
                {ref.allow !== local && <Badge tone="fail">netlist disagrees with reference rule</Badge>}
              </div>
              <ul className="mb-4 space-y-1.5 text-sm" aria-label="Why">
                {ref.checks.map((c) => (
                  <li key={c.label} className="flex items-center gap-2">
                    <span aria-hidden className={c.pass ? "text-signal" : "text-reject"}>
                      {c.pass ? "✓" : "✕"}
                    </span>
                    <span className={c.pass ? "text-ink" : "text-ink-2"}>{c.label}</span>
                  </li>
                ))}
                {cfg.params.template === "launchGuard" && (
                  <li className="pt-1 text-xs text-ink-3">Allowed if the first check passes, or both of the last two pass.</li>
                )}
              </ul>
              <KV
                rows={[
                  ["Size", <span key="s" className="num">{derived.size.toLocaleString()} units of {derived.specifiedSymbol} (rounded up{derived.size === 65535 ? ", saturated" : ""})</span>],
                  ["Input bytes", <Mono key="b">{bytesToHex(derived.bytes)}</Mono>],
                ]}
              />
              <div className="mt-4">
                <CircuitDiagram netlist={compiled.netlist} nIn={compiled.nIn} values={sim.values} height={260} />
              </div>
            </>
          ) : (
            <p className="text-sm text-ink-3">Enter a valid amount.</p>
          )}
        </Card>

        <Card title="Live TapeOut evaluation" aside={<Badge tone={network.isLocal ? "local" : "info"}>{network.label}</Badge>}>
          <p className="mb-3 text-sm text-ink-2">
            A read-only <Mono>eval</Mono> call to the published circuit on {network.label}, with the same input bytes. Nothing is
            signed or sent.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_120px_auto]">
            <input aria-label="Processor address" placeholder="Processor 0x…" className={inputCls} value={processor} onChange={(e) => setProcessor(e.target.value.trim())} data-testid="live-processor" />
            <input aria-label="Circuit id" placeholder="Circuit id" className={inputCls} value={circuitId} onChange={(e) => setCircuitId(e.target.value.trim())} data-testid="live-circuit" />
            <Button variant="secondary" onClick={runLive} disabled={live.busy || !derived} data-testid="live-run">
              {live.busy ? "Calling…" : "Evaluate on-chain"}
            </Button>
          </div>
          {live.error && (
            <div className="mt-3">
              <Notice tone="fail">{live.error}</Notice>
            </div>
          )}
          {live.raw !== undefined && (
            <div className="mt-4 flex flex-col gap-2 text-sm" data-testid="live-result">
              <div className="flex items-center gap-3">
                <Verdict allow={live.out} label={live.out ? "Processor returned 1" : "Processor returned 0"} />
                <Mono className="text-ink-3">raw 0x{live.raw}</Mono>
              </div>
              {live.netlistMatches ? (
                <p className="text-signal">The on-chain netlist equals the circuit compiled from this policy.</p>
              ) : (
                <p className="text-reject">The on-chain netlist does NOT equal this policy&apos;s compiled circuit; the live result is for a different circuit.</p>
              )}
              {live.out === local ? <p className="text-ink-2">Live result agrees with the local simulation.</p> : <p className="text-reject">Live result differs from the local simulation.</p>}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
