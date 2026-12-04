"use client";

import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { formatUnits, type Hex } from "viem";
import { Liquidity, Trade } from "@/components/PoolActions";
import { Badge, Card, Hash, KV, Mono, Notice, PageHeader } from "@/components/ui";
import { erc20Abi, poolManagerAbi, stateViewAbi } from "@/lib/abis";
import { ADDR, explorerAddress, explorerTx } from "@/lib/chains";
import { explainError, findPoolKey, listPolicies, publicClient, readCircuit, readPolicy, type BoundPolicy, type OnchainCircuit, type PoolKey } from "@/lib/onchain";
import { describe, toQuery, TEMPLATES, type PolicyConfig } from "@/lib/policy";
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
        {w.network.isLocal ? (
          <>
            Every pool created through the policy hook, read from the hook&apos;s <Mono>PolicyBound</Mono> events and the
            PoolManager&apos;s <Mono>Initialize</Mono> events on {w.network.label}.
          </>
        ) : (
          <>
            Pools published with this release, each checked live: the pool id is derived from its key and the binding is read
            from the hook (<Mono>policyOf</Mono>) on {w.network.label}.
          </>
        )}{" "}
        Nothing here is cached or invented.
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
  tokens: { address: Hex; symbol: string; decimals: number }[];
  initBlock: bigint;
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
      const found = await findPoolKey(net, hook, poolId, fromBlockFor(net, w.local));
      const key: PoolKey | undefined = found?.key;
      const circuit = await readCircuit(net, policy.processor, policy.circuitId);
      const tokens = key
        ? await Promise.all(
            [key.currency0, key.currency1].map(async (a) => ({
              address: a,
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
      setD({ policy, key, circuit, cfg, tokens, sqrtPriceX96, liquidity, now, initBlock: found?.block ?? fromBlockFor(net, w.local) });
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
        {key && cfg && (
          <div className="flex flex-col gap-6">
            <Trade poolKey={key} cfg={cfg} circuit={circuit} minutes={minutes} tokens={tokens} onChanged={load} />
            {d.sqrtPriceX96 !== undefined && <Liquidity poolKey={key} tokens={tokens} sqrtPriceX96={d.sqrtPriceX96} fromBlock={d.initBlock} onChanged={load} />}
          </div>
        )}
      </div>
    </>
  );
}
