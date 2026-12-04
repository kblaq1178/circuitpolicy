"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { formatUnits, numberToHex, parseUnits, type Address, type Hex } from "viem";
import { Badge, Button, Card, Field, Hash, KV, Mono, Notice, PageHeader, Verdict, inputCls } from "@/components/ui";
import { erc20Abi, poolManagerAbi, stateViewAbi, swapRouterAbi } from "@/lib/abis";
import { ADDR, explorerAddress, explorerTx } from "@/lib/chains";
import { simulate } from "@/lib/netlist";
import { explainError, isPolicyRejection, listPolicies, publicClient, readCircuit, readPolicy, simulateAndSend, type BoundPolicy, type OnchainCircuit, type PoolKey } from "@/lib/onchain";
import { MAX_SQRT_PRICE, MIN_SQRT_PRICE } from "@/lib/pool";
import { describe, deriveInput, explain, toQuery, TEMPLATES, type PolicyConfig } from "@/lib/policy";
import { recognize } from "@/lib/recognize";
import { useHookAddress, useWallet } from "@/lib/wallet";

export default function ExplorerPage() {
  return (
    <Suspense fallback={<p className="text-sm text-ink-3">Loading…</p>}>
      <Explorer />
    </Suspense>
  );
}

function Explorer() {
  const sp = useSearchParams();
  const pool = sp?.get("pool") as Hex | null;
  return pool ? <PoolDetail poolId={pool} /> : <PoolList />;
}

function fromBlockFor(net: ReturnType<typeof useWallet>["network"], local?: { forkBlock: number }) {
  return net.isLocal && local ? BigInt(local.forkBlock) + 1n : 0n;
}

function PoolList() {
  const w = useWallet();
  const hook = useHookAddress();
  const [rows, setRows] = useState<BoundPolicy[]>();
  const [err, setErr] = useState<string>();
  useEffect(() => {
    setRows(undefined);
    setErr(undefined);
    if (!hook) return;
    listPolicies(w.network, hook, fromBlockFor(w.network, w.local))
      .then(setRows)
      .catch((e) => setErr(explainError(e)));
  }, [hook, w.network, w.local]);

  return (
    <>
      <PageHeader eyebrow="Pools" title="Pools and their bound policies">
        Every pool created through the policy hook, read from the hook&apos;s <Mono>PolicyBound</Mono> events and the
        PoolManager&apos;s <Mono>Initialize</Mono> events on {w.network.label}. Nothing here is cached or invented.
      </PageHeader>
      {!hook ? (
        <Notice tone={w.network.isLocal ? "local" : "neutral"} title={`No policy hook on ${w.network.label}`}>
          {w.network.isLocal ? "Start the local fork (scripts\\local-fork.ps1) and reload." : "The hook has not been deployed to X Layer mainnet, so there are no mainnet pools to show."}
        </Notice>
      ) : err ? (
        <Notice tone="fail">{err}</Notice>
      ) : !rows ? (
        <p className="text-sm text-ink-3">Reading events…</p>
      ) : rows.length === 0 ? (
        <Notice title="No pools yet">
          Create one from the <Link className="underline" href="/studio">Policy Studio</Link>.
        </Notice>
      ) : (
        <div className="overflow-x-auto rounded-lg border border-rule bg-surface">
          <table className="w-full min-w-[720px] text-sm" data-testid="pool-table">
            <thead className="border-b border-rule text-left text-xs text-ink-3">
              <tr>
                <th className="px-4 py-2.5 font-medium">Pool</th>
                <th className="px-4 py-2.5 font-medium">Tokens</th>
                <th className="px-4 py-2.5 font-medium">Processor · circuit</th>
                <th className="px-4 py-2.5 font-medium">Creator</th>
                <th className="px-4 py-2.5 font-medium">Created</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.poolId} className="border-b border-rule last:border-0 hover:bg-[#fbfaf7]">
                  <td className="px-4 py-3">
                    <Link href={`/explorer?pool=${r.poolId}`} className="font-mono text-[13px] underline decoration-rule-strong underline-offset-2">
                      {r.poolId.slice(0, 10)}…
                    </Link>
                  </td>
                  <td className="px-4 py-3 font-mono text-[12px]">{r.key ? `${r.key.currency0.slice(0, 8)}… / ${r.key.currency1.slice(0, 8)}… · ${r.key.fee / 10000}%` : "—"}</td>
                  <td className="px-4 py-3 font-mono text-[12px]">
                    {r.processor.slice(0, 8)}… · #{r.circuitId.toString()}
                  </td>
                  <td className="px-4 py-3 font-mono text-[12px]">{r.creator.slice(0, 8)}…</td>
                  <td className="px-4 py-3 num">{new Date(Number(r.initTime) * 1000).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}

interface Detail {
  policy: BoundPolicy;
  key?: PoolKey;
  circuit: OnchainCircuit;
  cfg?: PolicyConfig;
  tokens: { symbol: string; decimals: number }[];
  sqrtPriceX96?: bigint;
  liquidity?: bigint;
  now: bigint;
}

function PoolDetail({ poolId }: { poolId: Hex }) {
  const w = useWallet();
  const hook = useHookAddress();
  const net = w.network;
  const [d, setD] = useState<Detail>();
  const [err, setErr] = useState<string>();

  const load = useCallback(async () => {
    if (!hook) return;
    try {
      const policy = await readPolicy(net, hook, poolId);
      if (!policy) return setErr("No policy is bound to this pool id on this network.");
      const c = publicClient(net);
      const inits = await c.getContractEvents({ address: ADDR.poolManager, abi: poolManagerAbi, eventName: "Initialize", args: { id: poolId }, fromBlock: fromBlockFor(net, w.local) });
      const e = inits[0]?.args;
      const key: PoolKey | undefined = e ? { currency0: e.currency0!, currency1: e.currency1!, fee: e.fee!, tickSpacing: e.tickSpacing!, hooks: e.hooks! } : undefined;
      const circuit = await readCircuit(net, policy.processor, policy.circuitId);
      const tokens = key
        ? await Promise.all(
            [key.currency0, key.currency1].map(async (a) => ({
              symbol: await c.readContract({ address: a, abi: erc20Abi, functionName: "symbol" }),
              decimals: await c.readContract({ address: a, abi: erc20Abi, functionName: "decimals" }),
            })),
          )
        : [];
      const params = recognize(circuit.netlist, circuit.nIn, circuit.nOut);
      const cfg: PolicyConfig | undefined =
        params && tokens.length === 2
          ? {
              params,
              token0: { ...tokens[0], unit: formatUnits(policy.unit0, tokens[0].decimals) },
              token1: { ...tokens[1], unit: formatUnits(policy.unit1, tokens[1].decimals) },
            }
          : undefined;
      let sqrtPriceX96: bigint | undefined;
      let liquidity: bigint | undefined;
      try {
        [sqrtPriceX96] = await c.readContract({ address: ADDR.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [poolId] });
        liquidity = await c.readContract({ address: ADDR.stateView, abi: stateViewAbi, functionName: "getLiquidity", args: [poolId] });
      } catch {
        /* optional */
      }
      const now = (await c.getBlock()).timestamp;
      setD({ policy, key, circuit, cfg, tokens, sqrtPriceX96, liquidity, now });
    } catch (e) {
      setErr(explainError(e));
    }
  }, [hook, net, poolId, w.local]);

  useEffect(() => {
    load();
  }, [load]);

  if (err) return <Notice tone="fail">{err}</Notice>;
  if (!d) return <p className="text-sm text-ink-3">Reading pool…</p>;
  const { policy, key, circuit, cfg, tokens } = d;
  const hashOk = circuit.netlistHash === policy.netlistHash;
  const minutes = Number((d.now - policy.initTime) / 60n);
  const price =
    d.sqrtPriceX96 && tokens.length === 2
      ? (Number(d.sqrtPriceX96) / 2 ** 96) ** 2 * 10 ** (tokens[0].decimals - tokens[1].decimals)
      : undefined;

  return (
    <>
      <PageHeader eyebrow="Pool" title={tokens.length === 2 ? `${tokens[0].symbol} / ${tokens[1].symbol}` : "Pool"}>
        <Link href="/explorer" className="text-sm underline">
          All pools
        </Link>
      </PageHeader>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,6fr)_minmax(0,6fr)]">
        <div className="flex flex-col gap-6">
          <Card title="Bound policy" aside={cfg ? <Badge tone="pass">verified</Badge> : <Badge tone="fail">unrecognised circuit</Badge>}>
            {cfg ? (
              <div className="space-y-1.5 text-[15px]" data-testid="pool-policy">
                <p className="text-xs font-semibold uppercase tracking-wide text-ink-3">{TEMPLATES[cfg.params.template].name}</p>
                {describe(cfg).map((t, i) => (
                  <p key={i} className={i ? "text-sm text-ink-2" : ""}>
                    {t}
                  </p>
                ))}
                <p className="pt-2 text-xs text-ink-3">
                  Recovered from the on-chain netlist alone and confirmed by recompiling the template: byte-identical.
                </p>
              </div>
            ) : (
              <p className="text-sm text-ink-2">The circuit is valid for the hook but is not one of the three templates, so it cannot be described automatically. Inspect it below.</p>
            )}
            <div className="mt-5">
              <KV
                rows={[
                  ["Pool id", <Hash key="p" value={poolId} />],
                  ["Creator", <Hash key="c" value={policy.creator} href={explorerAddress(net, policy.creator)} />],
                  ["Created", <span key="t" className="num">{new Date(Number(policy.initTime) * 1000).toLocaleString()} · {minutes.toLocaleString()} min ago (chain time)</span>],
                  ["Processor", <Hash key="pr" value={policy.processor} href={explorerAddress(net, policy.processor)} />],
                  ["Circuit", <span key="ci" className="num">#{policy.circuitId.toString()} · {circuit.gates} gates · {circuit.nIn} inputs</span>],
                  ["Netlist hash", <span key="h"><Hash value={policy.netlistHash} /> {hashOk ? <Badge tone="pass">matches processor</Badge> : <Badge tone="fail">differs</Badge>}</span>],
                  ["Units", tokens.length === 2 ? `1 unit = ${formatUnits(policy.unit0, tokens[0].decimals)} ${tokens[0].symbol} · ${formatUnits(policy.unit1, tokens[1].decimals)} ${tokens[1].symbol}` : `${policy.unit0} / ${policy.unit1}`],
                  ["Hook", hook ? <Hash key="hk" value={hook} href={explorerAddress(net, hook)} /> : "—"],
                ]}
              />
            </div>
            <div className="mt-4 flex flex-wrap gap-2 text-sm">
              <Link className="rounded-md border border-rule-strong px-3 py-1.5 hover:bg-sunken" href={`/inspect?${cfg ? toQuery(cfg) + "&" : ""}processor=${policy.processor}&circuit=${policy.circuitId}`}>
                Inspect circuit
              </Link>
              {cfg && (
                <Link className="rounded-md border border-rule-strong px-3 py-1.5 hover:bg-sunken" href={`/simulate?${toQuery(cfg)}&processor=${policy.processor}&circuit=${policy.circuitId}`}>
                  Simulate
                </Link>
              )}
            </div>
          </Card>
          <Card title="Pool configuration">
            <KV
              rows={[
                ["currency0", key ? <Hash key="0" value={key.currency0} href={explorerAddress(net, key.currency0)} /> : "—"],
                ["currency1", key ? <Hash key="1" value={key.currency1} href={explorerAddress(net, key.currency1)} /> : "—"],
                ["Fee", key ? `${key.fee / 10000}% · tick spacing ${key.tickSpacing}` : "—"],
                ["Price", price !== undefined && tokens.length === 2 ? `1 ${tokens[0].symbol} = ${price.toPrecision(6)} ${tokens[1].symbol}` : "—"],
                ["Liquidity", d.liquidity !== undefined ? <span key="l" className="num">{d.liquidity.toString()}</span> : "—"],
              ]}
            />
          </Card>
        </div>
        {key && cfg && <Enforce poolKey={key} cfg={cfg} circuit={circuit} minutes={minutes} onChanged={load} />}
      </div>
    </>
  );
}

function Enforce({ poolKey, cfg, circuit, minutes, onChanged }: { poolKey: PoolKey; cfg: PolicyConfig; circuit: OnchainCircuit; minutes: number; onChanged: () => void }) {
  const w = useWallet();
  const net = w.network;
  const [zeroForOne, setZf] = useState(true);
  const [exactInput, setEx] = useState(true);
  const [amount, setAmount] = useState("50");
  const [res, setRes] = useState<{ phase: "idle" | "checking" | "sending"; onchainAllow?: boolean; reason?: string; hash?: Hex; sent?: boolean; delta?: string }>({ phase: "idle" });
  const [warp, setWarp] = useState(15);

  const spec = exactInput === zeroForOne ? cfg.token0 : cfg.token1;
  let raw: bigint | undefined;
  try {
    raw = /^\d+(\.\d+)?$/.test(amount) ? parseUnits(amount, spec.decimals) : undefined;
  } catch {
    raw = undefined;
  }
  const derived = raw !== undefined ? deriveInput(cfg, { zeroForOne, exactInput, amountRaw: raw, minutesSinceCreation: minutes }, circuit.nIn) : undefined;
  const local = derived ? simulate(circuit.netlist, circuit.nIn, 1, derived.bytes).outputs[0] : undefined;
  const why = derived ? explain(cfg.params, derived.size, { zeroForOne, exactInput, minutesSinceCreation: minutes }) : undefined;

  const router = w.local?.swapRouter;
  const call = () => ({
    address: router as Address,
    abi: swapRouterAbi,
    functionName: "swap" as const,
    args: [
      poolKey,
      { zeroForOne, amountSpecified: exactInput ? -raw! : raw!, sqrtPriceLimitX96: zeroForOne ? MIN_SQRT_PRICE + 1n : MAX_SQRT_PRICE - 1n },
      { takeClaims: false, settleUsingBurn: false },
      "0x" as Hex,
    ] as const,
  });

  const check = async () => {
    if (!raw || !router || !w.account) return;
    setRes({ phase: "checking" });
    try {
      await publicClient(net).simulateContract({ ...call(), account: w.account });
      setRes({ phase: "idle", onchainAllow: true, reason: "The PoolManager executed the swap in simulation; the hook's circuit returned 1." });
    } catch (e) {
      setRes({ phase: "idle", onchainAllow: isPolicyRejection(e) ? false : undefined, reason: explainError(e) });
    }
  };

  const send = async () => {
    if (!raw || !router || !w.walletClient || !w.account) return;
    setRes((r) => ({ ...r, phase: "sending" }));
    try {
      const c = publicClient(net);
      const tok = zeroForOne ? poolKey.currency1 : poolKey.currency0;
      const before = await c.readContract({ address: tok, abi: erc20Abi, functionName: "balanceOf", args: [w.account] });
      // Simulate first: a policy rejection is reported with its decoded reason and never broadcast.
      const { hash } = await simulateAndSend(net, w.walletClient, w.account, call());
      const after = await c.readContract({ address: tok, abi: erc20Abi, functionName: "balanceOf", args: [w.account] });
      const outSide = zeroForOne ? cfg.token1 : cfg.token0;
      setRes({ phase: "idle", onchainAllow: true, sent: true, hash, delta: `received ${formatUnits(after - before, outSide.decimals)} ${outSide.symbol}` });
      onChanged();
    } catch (e) {
      setRes({ phase: "idle", onchainAllow: isPolicyRejection(e) ? false : undefined, reason: explainError(e) });
    }
  };

  const advance = async () => {
    const rpc = net.chain.rpcUrls.default.http[0];
    const post = (method: string, params: unknown[]) =>
      fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    await post("evm_increaseTime", [numberToHex(warp * 60)]);
    await post("evm_mine", []);
    setRes({ phase: "idle" });
    onChanged();
  };

  return (
    <Card title="Enforcement" aside={<Badge tone={net.isLocal ? "local" : "info"}>{net.isLocal ? "local fork" : net.label}</Badge>}>
      {!net.isLocal ? (
        <p className="text-sm text-ink-2">Swaps on mainnet are not part of this build. Use the Simulator for a read-only evaluation against the published circuit.</p>
      ) : (
        <>
          <p className="mb-4 text-sm text-ink-2">
            Try a swap through v4-core&apos;s test swap router on the local fork. &quot;Check&quot; simulates the real PoolManager
            call (no transaction); &quot;Swap&quot; sends it. The hook asks the TapeOut circuit on every swap.
          </p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Direction" htmlFor="e-dir">
              <select id="e-dir" className={inputCls} value={zeroForOne ? "1" : "0"} onChange={(e) => setZf(e.target.value === "1")} data-testid="enf-dir">
                <option value="1">Sell {cfg.token0.symbol}</option>
                <option value="0">Sell {cfg.token1.symbol}</option>
              </select>
            </Field>
            <Field label="Type" htmlFor="e-type">
              <select id="e-type" className={inputCls} value={exactInput ? "in" : "out"} onChange={(e) => setEx(e.target.value === "in")}>
                <option value="in">Exact input</option>
                <option value="out">Exact output</option>
              </select>
            </Field>
            <Field label={`Amount (${spec.symbol})`} htmlFor="e-amt">
              <input id="e-amt" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value.trim())} data-testid="enf-amount" />
            </Field>
          </div>

          {derived && why && (
            <div className="mt-4 rounded-md border border-rule bg-[#fbfaf7] p-3 text-sm">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-ink-3">Expected at minute {minutes.toLocaleString()}:</span>
                <Verdict allow={local} />
                <span className="text-ink-3">size {derived.size.toLocaleString()} units</span>
              </div>
              <ul className="mt-2 space-y-1 text-[13px]">
                {why.checks.map((c) => (
                  <li key={c.label} className={c.pass ? "text-ink" : "text-ink-3"}>
                    {c.pass ? "✓" : "✕"} {c.label}
                  </li>
                ))}
              </ul>
            </div>
          )}

          <div className="mt-4 flex flex-wrap gap-2">
            <Button variant="secondary" onClick={check} disabled={!w.ready || !derived || res.phase !== "idle"} data-testid="enf-check">
              {res.phase === "checking" ? "Checking…" : "Check on-chain"}
            </Button>
            <Button onClick={send} disabled={!w.ready || !derived || res.phase !== "idle"} data-testid="enf-swap">
              {res.phase === "sending" ? "Swapping…" : "Swap"}
            </Button>
          </div>
          {!w.ready && <p className="mt-2 text-xs text-ink-3">Connect the local fork test account to send swaps.</p>}

          {res.reason !== undefined || res.sent ? (
            <div className="mt-4" data-testid="enf-result" data-allow={String(res.onchainAllow)}>
              {res.onchainAllow === true && (
                <Notice tone="pass" title={res.sent ? "Swap executed" : "Swap would be allowed"}>
                  {res.sent ? (
                    <>
                      {res.delta}. Tx <Hash value={res.hash!} href={explorerTx(net, res.hash!)} /> (local fork)
                    </>
                  ) : (
                    res.reason
                  )}
                </Notice>
              )}
              {res.onchainAllow === false && (
                <Notice tone="fail" title="Rejected by the pool's policy">
                  {res.reason}. Balances are unchanged.
                </Notice>
              )}
              {res.onchainAllow === undefined && <Notice tone="fail" title="Swap failed for another reason">{res.reason}</Notice>}
              {res.onchainAllow !== undefined && local !== undefined && res.onchainAllow !== local && <p className="mt-2 text-xs text-reject">On-chain result differs from the local expectation.</p>}
            </div>
          ) : null}

          <div className="mt-6 border-t border-rule pt-4">
            <p className="text-sm font-medium">Local time control</p>
            <p className="mb-2 text-xs text-ink-3">Moves the local fork&apos;s clock forward (anvil evm_increaseTime). Only possible on a local chain.</p>
            <div className="flex items-center gap-2">
              <input aria-label="Minutes to advance" type="number" min={1} className={`${inputCls} max-w-24`} value={warp} onChange={(e) => setWarp(Math.max(1, Number(e.target.value) || 1))} />
              <Button variant="secondary" onClick={advance} data-testid="enf-warp">
                Advance {warp} min
              </Button>
            </div>
          </div>
        </>
      )}
    </Card>
  );
}
