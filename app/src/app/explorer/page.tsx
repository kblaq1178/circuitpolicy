"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense, useCallback, useEffect, useState } from "react";
import { formatUnits, type Hex } from "viem";
import { Liquidity, Trade } from "@/components/PoolActions";
import { Badge, Card, Hash, KV, Mono, Notice, PageHeader, cx, linkButtonCls } from "@/components/ui";
import { erc20Abi, stateViewAbi } from "@/lib/abis";
import { ADDR, explorerAddress, MAINNET_POOLS } from "@/lib/chains";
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

/** Rows whose token symbols and circuit are read individually; beyond this the table shows ids only. */
const ENRICH_LIMIT = 50;

function PoolList() {
  const w = useWallet();
  const hook = useHookAddress();
  const [rows, setRows] = useState<BoundPolicy[]>();
  const [err, setErr] = useState<string>();
  const [lookup, setLookup] = useState("");
  const router = useRouter();
  useEffect(() => {
    setRows(undefined);
    setErr(undefined);
    if (!hook) return;
    listPolicies(w.network, hook, fromBlockFor(w.network, w.local))
      .then(setRows)
      .catch((e) => setErr(explainError(e)));
  }, [hook, w.network, w.local]);
  const lookupOk = /^0x[0-9a-fA-F]{64}$/.test(lookup);

  return (
    <>
      <PageHeader title="Pools and their bound policies">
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
        Nothing here is cached or invented. No volume, TVL or price history is shown, because none is indexed.
      </PageHeader>

      <form
        className="mb-6 flex flex-col gap-2 sm:flex-row"
        onSubmit={(e) => {
          e.preventDefault();
          if (lookupOk) router.push(`/explorer?pool=${lookup}`);
        }}
      >
        <label htmlFor="pool-lookup" className="sr-only">
          Pool id
        </label>
        <input
          id="pool-lookup"
          placeholder="Open a pool by id: 0x… (32 bytes)"
          className="w-full min-w-0 rounded-md border border-rule-strong bg-sunken px-3 py-2 font-mono text-sm text-ink placeholder:text-ink-3 focus:border-signal focus:outline-none sm:flex-1"
          value={lookup}
          onChange={(e) => setLookup(e.target.value.trim())}
          aria-invalid={lookup !== "" && !lookupOk}
          data-testid="pool-lookup"
        />
        <button type="submit" disabled={!lookupOk} className={cx(linkButtonCls.secondary, "min-h-9 py-2 disabled:opacity-40")}>
          Open pool
        </button>
      </form>

      {!hook ? (
        <Notice tone={w.network.isLocal ? "local" : "neutral"} title={`No policy hook on ${w.network.label}`}>
          {w.network.isLocal ? "Start the local fork (scripts\\local-fork.ps1) and reload." : "The hook has not been deployed to X Layer mainnet, so there are no mainnet pools to show."}
        </Notice>
      ) : err ? (
        <Notice tone="fail">{err}</Notice>
      ) : !rows ? (
        <p className="text-sm text-ink-3" role="status">
          Reading events…
        </p>
      ) : rows.length === 0 ? (
        <Notice title="No pools yet">
          Create one from the <Link className="underline" href="/studio">Policy Studio</Link>.
        </Notice>
      ) : (
        <>
          <div className="relative overflow-x-auto rounded-xl border border-rule bg-surface">
            <table className="w-full min-w-[880px] text-sm" data-testid="pool-table">
              <caption className="sr-only">Pools created through the policy hook on {w.network.label}</caption>
              <thead className="border-b border-rule bg-sunken text-left text-meta font-medium text-ink-3">
                <tr>
                  <th scope="col" className="px-4 py-3 font-medium">Pair</th>
                  <th scope="col" className="px-4 py-3 font-medium">Pool id</th>
                  <th scope="col" className="px-4 py-3 font-medium">Fee</th>
                  <th scope="col" className="px-4 py-3 font-medium">Policy</th>
                  <th scope="col" className="px-4 py-3 font-medium">Creator</th>
                  <th scope="col" className="px-4 py-3 font-medium">Created</th>
                  <th scope="col" className="px-4 py-3 font-medium">
                    <span className="sr-only">Actions</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <PoolRow key={r.poolId} r={r} enrich={i < ENRICH_LIMIT} />
                ))}
              </tbody>
            </table>
          </div>
          <p className="mt-3 text-xs text-ink-3">
            {w.network.isLocal
              ? `History: events since the fork block (${w.local?.forkBlock.toLocaleString() ?? "?"}) on this local chain.`
              : `History: the ${MAINNET_POOLS.length} pool${MAINNET_POOLS.length === 1 ? "" : "s"} configured in this release build (the public RPC serves only 100-block log ranges, so pools are not discovered by scanning). Open any other pool by id above.`}
            {rows.length > ENRICH_LIMIT && ` Symbols and policies are read for the first ${ENRICH_LIMIT} rows.`}
          </p>
        </>
      )}
    </>
  );
}

interface RowMeta {
  symbols?: [string, string];
  template?: string;
  hashOk?: boolean;
  failed?: boolean;
}

function PoolRow({ r, enrich }: { r: BoundPolicy; enrich: boolean }) {
  const w = useWallet();
  const net = w.network;
  const [m, setM] = useState<RowMeta>({});
  useEffect(() => {
    if (!enrich) return;
    let live = true;
    const c = publicClient(net);
    Promise.all([
      r.key ? Promise.all([r.key.currency0, r.key.currency1].map((a) => c.readContract({ address: a, abi: erc20Abi, functionName: "symbol" }))) : Promise.resolve(undefined),
      readCircuit(net, r.processor, r.circuitId),
    ])
      .then(([syms, circuit]) => {
        if (!live) return;
        const p = recognize(circuit.netlist, circuit.nIn, circuit.nOut);
        setM({ symbols: syms as [string, string] | undefined, template: p ? TEMPLATES[p.template].name : undefined, hashOk: circuit.netlistHash === r.netlistHash });
      })
      .catch(() => live && setM({ failed: true }));
    return () => {
      live = false;
    };
  }, [enrich, net, r]);

  return (
    <tr className="border-b border-rule last:border-0 hover:bg-raised">
      <td className="px-4 py-3">
        <span className="font-medium text-ink">{m.symbols ? `${m.symbols[0]} / ${m.symbols[1]}` : r.key ? <Mono className="text-ink-2">{`${r.key.currency0.slice(0, 6)}… / ${r.key.currency1.slice(0, 6)}…`}</Mono> : "—"}</span>
      </td>
      <td className="px-4 py-3">
        <Link href={`/explorer?pool=${r.poolId}`} className="font-mono text-[12.5px] text-ink-2 underline decoration-rule-strong underline-offset-2 hover:text-ink hover:decoration-signal">
          {r.poolId.slice(0, 10)}…{r.poolId.slice(-4)}
        </Link>
      </td>
      <td className="num px-4 py-3 text-ink-2">{r.key ? `${r.key.fee / 10000}%` : "—"}</td>
      <td className="px-4 py-3">
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="text-ink">{m.template ?? (m.failed ? "unreadable" : enrich ? "…" : "—")}</span>
          {m.hashOk !== undefined &&
            (m.hashOk && m.template ? <Badge tone="pass">✓ verified</Badge> : m.hashOk ? <Badge>custom circuit</Badge> : <Badge tone="fail">hash differs</Badge>)}
        </div>
        <Mono className="text-meta text-ink-3">
          {r.processor.slice(0, 8)}… #{r.circuitId.toString()}
        </Mono>
      </td>
      <td className="px-4 py-3">
        <Mono className="text-ink-2">{r.creator.slice(0, 6)}…{r.creator.slice(-4)}</Mono>
      </td>
      <td className="num px-4 py-3 text-ink-2">{new Date(Number(r.initTime) * 1000).toLocaleString()}</td>
      <td className="px-4 py-3">
        <div className="flex justify-end gap-1.5">
          <Link href={`/explorer?pool=${r.poolId}`} className="press group inline-flex min-h-9 items-center gap-1 rounded-md border border-rule-strong px-3 text-xs font-medium text-ink transition-colors duration-150 hover:border-ink-3 hover:bg-raised" aria-label={`Trade in pool ${r.poolId.slice(0, 10)}`}>
            Trade
          </Link>
          <Link href={`/inspect?processor=${r.processor}&circuit=${r.circuitId}`} className="press inline-flex min-h-9 items-center rounded-md border border-rule-strong px-3 text-xs font-medium text-ink-2 transition-colors duration-150 hover:border-ink-3 hover:bg-raised hover:text-ink" aria-label={`Inspect the circuit of pool ${r.poolId.slice(0, 10)}`}>
            Inspect
          </Link>
        </div>
      </td>
    </tr>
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
  if (!d)
    return (
      <p className="text-sm text-ink-3" role="status">
        Reading pool…
      </p>
    );
  const { policy, key, circuit, cfg, tokens } = d;
  const hashOk = circuit.netlistHash === policy.netlistHash;
  const minutes = Number((d.now - policy.initTime) / 60n);
  const price =
    d.sqrtPriceX96 && tokens.length === 2
      ? (Number(d.sqrtPriceX96) / 2 ** 96) ** 2 * 10 ** (tokens[0].decimals - tokens[1].decimals)
      : undefined;
  // Read-only build (mainnet writes off): no liquidity management, and no trade form for an empty pool.
  // The local fork always has writes on, so the full flow stays available there.
  const readOnly = !net.writesEnabled;
  const empty = d.liquidity === 0n;
  const poolConfig = (
    <Card title="Pool configuration">
      <KV
        rows={[
          ["currency0", key ? <span key="0" className="flex flex-wrap items-center gap-1.5">{tokens[0] && <span className="text-ink">{tokens[0].symbol}</span>}<Hash value={key.currency0} href={explorerAddress(net, key.currency0)} /></span> : "—"],
          ["currency1", key ? <span key="1" className="flex flex-wrap items-center gap-1.5">{tokens[1] && <span className="text-ink">{tokens[1].symbol}</span>}<Hash value={key.currency1} href={explorerAddress(net, key.currency1)} /></span> : "—"],
          ["Fee", key ? `${key.fee / 10000}% · tick spacing ${key.tickSpacing}` : "—"],
          ["Price", price !== undefined && tokens.length === 2 ? `1 ${tokens[0].symbol} = ${price.toPrecision(6)} ${tokens[1].symbol}` : "—"],
          ["Liquidity", d.liquidity !== undefined ? <span key="l" className="num">{d.liquidity.toString()}</span> : "—"],
        ]}
      />
      <p className="mt-3 text-xs text-ink-3">Liquidity is the pool&apos;s raw in-range liquidity from StateView, not a value in any currency.</p>
    </Card>
  );

  return (
    <>
      <nav aria-label="Breadcrumb" className="mb-4 text-sm">
        <Link href="/explorer" className="text-ink-3 hover:text-ink">
          All pools
        </Link>
        <span aria-hidden className="mx-2 text-ink-3">
          /
        </span>
        <span className="font-mono text-xs text-ink-2">{poolId.slice(0, 10)}…</span>
      </nav>
      <PageHeader title={tokens.length === 2 ? `${tokens[0].symbol} / ${tokens[1].symbol}` : "Pool"}>
        <div className="flex flex-wrap items-center gap-2">
          {cfg && <Badge tone="pass">✓ {TEMPLATES[cfg.params.template].name}</Badge>}
          {key && <Badge>{key.fee / 10000}% fee</Badge>}
          <Badge tone={net.isLocal ? "local" : "info"}>{net.isLocal ? "local fork" : net.label}</Badge>
          {price !== undefined && (
            <span className="num text-sm text-ink-3">
              1 {tokens[0].symbol} = {price.toPrecision(6)} {tokens[1].symbol} (pool price)
            </span>
          )}
        </div>
      </PageHeader>
      <div className="grid grid-cols-1 items-start gap-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)]">
        <div className="flex min-w-0 flex-col gap-6">
          <Card title="Bound policy" aside={cfg ? <Badge tone="pass">verified</Badge> : <Badge tone="fail">unrecognised circuit</Badge>}>
            {cfg ? (
              <div className="space-y-1.5 text-[15px]" data-testid="pool-policy">
                <p className="text-meta font-medium text-ink-3">{TEMPLATES[cfg.params.template].name}</p>
                {describe(cfg).map((t, i) => (
                  <p key={i} className={i ? "text-sm text-ink-2" : "text-ink"}>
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
            <div className="mt-4 flex flex-wrap gap-2 text-sm">
              <Link className={cx(linkButtonCls.secondary, "min-h-9 py-1.5")} href={`/inspect?${cfg ? toQuery(cfg) + "&" : ""}processor=${policy.processor}&circuit=${policy.circuitId}`}>
                Inspect circuit
              </Link>
              {cfg && (
                <Link className={cx(linkButtonCls.secondary, "min-h-9 py-1.5")} href={`/simulate?${toQuery(cfg)}&processor=${policy.processor}&circuit=${policy.circuitId}`}>
                  Simulate
                </Link>
              )}
            </div>
            <div className="mt-5 border-t border-rule pt-4">
              <KV
                rows={[
                  ["Pool id", <Hash key="p" value={poolId} />],
                  ["Creator", <Hash key="c" value={policy.creator} href={explorerAddress(net, policy.creator)} />],
                  ["Created", <span key="t" className="num">{new Date(Number(policy.initTime) * 1000).toLocaleString()} · {minutes.toLocaleString()} min ago (chain time)</span>],
                  ["Processor", <Hash key="pr" value={policy.processor} href={explorerAddress(net, policy.processor)} />],
                  ["Circuit", <span key="ci" className="num">#{policy.circuitId.toString()} · {circuit.gates} gates · {circuit.nIn} inputs</span>],
                  ["Netlist hash", <span key="h" className="flex flex-wrap items-center gap-1.5"><Hash value={policy.netlistHash} /> {hashOk ? <Badge tone="pass">matches processor</Badge> : <Badge tone="fail">differs</Badge>}</span>],
                  ["Units", tokens.length === 2 ? `1 unit = ${formatUnits(policy.unit0, tokens[0].decimals)} ${tokens[0].symbol} · ${formatUnits(policy.unit1, tokens[1].decimals)} ${tokens[1].symbol}` : `${policy.unit0} / ${policy.unit1}`],
                  ["Hook", hook ? <Hash key="hk" value={hook} href={explorerAddress(net, hook)} /> : "—"],
                ]}
              />
            </div>
          </Card>
          {!readOnly && poolConfig}
        </div>
        {readOnly ? (
          <div className="flex min-w-0 flex-col gap-6">
            {empty ? (
              <Card title="Trading" aside={<Badge>unavailable</Badge>}>
                <div data-testid="pool-no-liquidity">
                  <Notice title={cfg ? "Verified policy, no liquidity" : "Bound policy, no liquidity"}>
                    {cfg
                      ? "The policy is bound to this pool on-chain and its circuit matches the template byte-for-byte, "
                      : "A policy is bound to this pool on-chain, "}
                    but the pool holds no liquidity, so no swap can trade against it. This public build is read-only: it does not add liquidity or
                    send transactions.
                  </Notice>
                  {cfg && (
                    <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm">
                      <Link className={cx(linkButtonCls.secondary, "min-h-9 py-1.5")} href={`/simulate?${toQuery(cfg)}&processor=${policy.processor}&circuit=${policy.circuitId}`}>
                        Simulate swaps against this policy
                      </Link>
                      <span className="text-ink-3">Runs the published circuit in your browser.</span>
                    </div>
                  )}
                </div>
              </Card>
            ) : (
              key && cfg && <Trade poolKey={key} cfg={cfg} circuit={circuit} minutes={minutes} tokens={tokens} onChanged={load} />
            )}
            {poolConfig}
          </div>
        ) : (
          key &&
          cfg && (
            <div className="flex min-w-0 flex-col gap-6">
              <Trade poolKey={key} cfg={cfg} circuit={circuit} minutes={minutes} tokens={tokens} onChanged={load} />
              {d.sqrtPriceX96 !== undefined && <Liquidity poolKey={key} tokens={tokens} sqrtPriceX96={d.sqrtPriceX96} fromBlock={d.initBlock} onChanged={load} />}
            </div>
          )
        )}
      </div>
    </>
  );
}
