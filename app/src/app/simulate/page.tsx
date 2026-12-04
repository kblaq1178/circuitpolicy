"use client";

import Link from "next/link";
import { Suspense, useState } from "react";
import { bytesToHex, formatUnits, isAddress, parseUnits, type Address } from "viem";
import { CircuitDiagram } from "@/components/CircuitDiagram";
import { Badge, Button, Card, Decision, Field, Mono, Notice, PageHeader, Stat, Verdict, cx, inputCls } from "@/components/ui";
import { bytesEqual, simulate } from "@/lib/netlist";
import { liveEval, readCircuit } from "@/lib/onchain";
import { MAX_FIELD, deriveInput, describe, explain, unitRaw, type PolicyParams } from "@/lib/policy";
import { usePolicyQuery } from "@/lib/usePolicyQuery";
import { useWallet } from "@/lib/wallet";

export default function SimulatePage() {
  return (
    <>
      <PageHeader title="What would this policy do to a swap?">
        Enter swap conditions. The app derives the exact input bits the hook would send, runs the netlist locally, and
        explains the result. If the circuit is already published, you can also ask the TapeOut processor itself.
      </PageHeader>
      <Suspense fallback={<p className="text-sm text-ink-3">Loading…</p>}>
        <Simulator />
      </Suspense>
    </>
  );
}

/** The cap that applies at this minute (Launch Guard), or the single cap. */
function capAt(p: PolicyParams, mins: number): number {
  if (p.template === "launchGuard") return Math.min(mins, MAX_FIELD) >= p.tMin ? p.kLate : p.kEarly;
  return p.k;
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
  const cap = capAt(cfg.params, mins);
  const unit = unitRaw(specSide);
  const amt = (k: number) => formatUnits(BigInt(k) * unit, specSide.decimals);
  const amountChips: [string, string][] = [
    ["½ cap", amt(Math.floor(cap / 2))],
    ["at cap", amt(cap)],
    ["cap + 1 unit", amt(Math.min(cap + 1, MAX_FIELD))],
    ["2× cap", amt(Math.min(cap * 2, MAX_FIELD))],
  ];
  const minuteChips: [string, number][] =
    cfg.params.template === "launchGuard"
      ? [
          ["creation", 0],
          ["window − 1", Math.max(0, cfg.params.tMin - 1)],
          ["window ends", cfg.params.tMin],
          ["+1 day", cfg.params.tMin + 1440],
        ]
      : [];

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
      <div className="flex min-w-0 flex-col gap-6">
        <Card title="Swap conditions">
          <div className="grid grid-cols-1 gap-4">
            <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-1 xl:grid-cols-2">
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
            </div>
            <Field label={`Specified amount, in ${specSide.symbol}`} htmlFor="sim-amt" error={amountErr} hint={`The ${exactInput ? "input" : "output"} token is ${specSide.symbol} for this swap.`}>
              <input id="sim-amt" data-testid="sim-amount" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value.trim())} aria-invalid={!!amountErr} inputMode="decimal" />
            </Field>
            <Chips label="Quick amounts" items={amountChips.map(([l, v]) => [`${l} · ${v}`, () => setAmount(v), v === amount])} />
            <Field label="Minutes since pool creation" htmlFor="sim-min" hint="Saturates at 65,535">
              <input id="sim-min" data-testid="sim-minutes" type="number" min={0} className={inputCls} value={mins} onChange={(e) => setMins(Math.max(0, Number(e.target.value) || 0))} />
            </Field>
            {minuteChips.length > 0 && <Chips label="Quick times" items={minuteChips.map(([l, v]) => [`${l} · ${v.toLocaleString()}`, () => setMins(v), v === mins])} />}
          </div>
        </Card>
        <Card title="Policy under test">
          <div className="space-y-1.5 text-sm text-ink-2">
            {describe(cfg).slice(0, 2).map((t, i) => (
              <p key={i}>{t}</p>
            ))}
          </div>
          <Link href={`/studio?${query}`} className="mt-3 inline-block text-xs text-ink-3 underline underline-offset-2 hover:text-signal">
            Edit in Policy Studio
          </Link>
        </Card>
      </div>

      <div className="flex min-w-0 flex-col gap-6">
        <Card title="Local simulation" aside={<Badge>runs in this browser</Badge>}>
          {derived && sim && ref ? (
            <>
              <div aria-live="polite">
                <Decision
                  testId="local-verdict"
                  allow={!!local}
                  title={local ? "Swap allowed" : "Swap rejected"}
                  detail={local ? "The netlist outputs 1. The hook would let this swap through." : "The netlist outputs 0. The hook would revert this swap with SwapRejectedByPolicy."}
                />
              </div>
              {ref.allow !== local && (
                <div className="mt-2">
                  <Badge tone="fail">netlist disagrees with reference rule</Badge>
                </div>
              )}
              <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="Amount" value={amount || "—"} hint={specSide.symbol} />
                <Stat label="Size" value={derived.size.toLocaleString()} hint={derived.size === MAX_FIELD ? "units · saturated" : "units, rounded up"} />
                <Stat label="Cap now" value={cap.toLocaleString()} hint={`units = ${amt(cap)} ${specSide.symbol}`} />
                <Stat label="Minute" value={Math.min(mins, MAX_FIELD).toLocaleString()} hint="since creation" />
              </div>
              <ul className="mt-4 space-y-1.5 text-sm" aria-label="Conditions">
                {ref.checks.map((c) => (
                  <li key={c.label} className="flex items-center gap-2">
                    <span aria-hidden className={cx("font-mono", c.pass ? "text-pass" : "text-reject")}>
                      {c.pass ? "✓" : "✕"}
                    </span>
                    <span className="sr-only">{c.pass ? "met:" : "not met:"}</span>
                    <span className={c.pass ? "text-ink" : "text-ink-3"}>{c.label}</span>
                  </li>
                ))}
                {cfg.params.template === "launchGuard" && <li className="pl-5 text-xs text-ink-3">Allowed if the first check passes, or both of the last two pass.</li>}
              </ul>
              <div className="mt-4 flex flex-wrap items-center gap-2 text-xs text-ink-3">
                Input bytes <Mono className="hex-wrap text-ink-2">{bytesToHex(derived.bytes)}</Mono>
              </div>
              <div className="mt-4">
                <CircuitDiagram netlist={compiled.netlist} nIn={compiled.nIn} values={sim.values} height={260} />
              </div>
            </>
          ) : (
            <p className="text-sm text-ink-3">Enter a valid amount.</p>
          )}
        </Card>

        <Card title="Live TapeOut evaluation" aside={<Badge tone={network.isLocal ? "local" : "info"}>{network.isLocal ? "local fork read" : `${network.label} read`}</Badge>}>
          <p className="mb-3 text-sm text-ink-2">
            A read-only <Mono>eval</Mono> call to the published circuit on {network.label}, with the same input bytes. Nothing is
            signed or sent. Unlike the simulation above, the answer comes from the processor contract.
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
              <div className="flex flex-wrap items-center gap-3">
                <Verdict allow={live.out} label={live.out ? "Processor returned 1" : "Processor returned 0"} />
                <Mono className="text-ink-3">raw 0x{live.raw}</Mono>
              </div>
              {live.netlistMatches ? (
                <p className="text-pass">✓ The on-chain netlist equals the circuit compiled from this policy.</p>
              ) : (
                <p className="text-reject">✕ The on-chain netlist does NOT equal this policy&apos;s compiled circuit; the live result is for a different circuit.</p>
              )}
              {live.out === local ? <p className="text-ink-2">Live result agrees with the local simulation.</p> : <p className="text-reject">Live result differs from the local simulation.</p>}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}

function Chips({ label, items }: { label: string; items: [string, () => void, boolean][] }) {
  return (
    <div role="group" aria-label={label} className="-mt-2 flex flex-wrap gap-1.5">
      {items.map(([l, fn, on]) => (
        <button
          key={l}
          type="button"
          onClick={fn}
          aria-pressed={on}
          className={cx(
            "press num inline-flex min-h-9 items-center rounded-full border px-3 text-meta transition-[background-color,border-color,color,transform] duration-150",
            on ? "border-ink bg-ink text-paper" : "border-rule-strong text-ink-2 hover:border-ink-3 hover:text-ink",
          )}
        >
          {l}
        </button>
      ))}
    </div>
  );
}
