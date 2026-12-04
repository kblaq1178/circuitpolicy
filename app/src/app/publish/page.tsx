"use client";

import Link from "next/link";
import { Suspense, useCallback, useEffect, useMemo, useState } from "react";
import { formatUnits, isAddress, parseUnits, type Address } from "viem";
import { TxStep } from "@/components/TxStep";
import { Badge, Button, Card, Field, Hash, KV, Notice, PageHeader, inputCls } from "@/components/ui";
import { circuitsAbi, erc20Abi, factoryAbi, hookAbi, liquidityRouterAbi, transistorsAbi } from "@/lib/abis";
import { ADDR, explorerAddress } from "@/lib/chains";
import { bytesEqual, netlistHash, netlistHex } from "@/lib/netlist";
import { explainError, poolIdOf, publicClient, readCircuit, readPolicy, withRetry, type BoundPolicy, type PoolKey } from "@/lib/onchain";
import { FEE_TIERS, fullRangeTicks, priceToSqrtX96 } from "@/lib/pool";
import { describe, unitRaw } from "@/lib/policy";
import { usePolicyQuery } from "@/lib/usePolicyQuery";
import { useHookAddress, useWallet } from "@/lib/wallet";

const NEW_CPU = { name: "CircuitPolicy Gates", symbol: "CPGATE", story: "Trading-policy circuits for Uniswap v4 pools (CircuitPolicy).", supply: 1_000_000n, mintPrice: 10_000n };
const BEM_DECIMALS = 8;
const bem = (v: bigint) => `${formatUnits(v, BEM_DECIMALS)} BEM`;

export default function PublishPage() {
  return (
    <>
      <PageHeader eyebrow="Publish & Bind" title="Publish the circuit, then create the pool with it">
        Each step shows the exact contract call, the tokens it spends and its gas before you sign. Binding and pool
        creation happen in one call, so nobody can attach a different policy to your pool.
      </PageHeader>
      <Suspense fallback={<p className="text-sm text-ink-3">Loading…</p>}>
        <Publish />
      </Suspense>
    </>
  );
}

interface Chain {
  deployFee?: bigint;
  protocolFee?: bigint;
  bemBalance?: bigint;
  okbBalance?: bigint;
  allowFactory?: bigint;
  transistors?: Address;
  isCpu?: boolean;
  mintPrice?: bigint;
  tapeoutFee?: bigint;
  gatesHeld?: bigint;
  allowTransistors?: bigint;
}

function Publish() {
  const { cfg, issues, compiled, query, sp } = usePolicyQuery();
  const w = useWallet();
  const hook = useHookAddress();
  const net = w.network;
  const [processor, setProcessor] = useState<string>(sp?.get("processor") ?? "");
  const [circuitId, setCircuitId] = useState<bigint | undefined>(sp?.get("circuit") ? BigInt(sp.get("circuit")!) : undefined);
  const [mode, setMode] = useState<"new" | "existing">(sp?.get("processor") ? "existing" : "new");
  const [s, setS] = useState<Chain>({});
  const [pubCheck, setPubCheck] = useState<{ ok: boolean; msg: string }>();
  const [tok0, setTok0] = useState("");
  const [tok1, setTok1] = useState("");
  const [feeIdx, setFeeIdx] = useState(2);
  const [price, setPrice] = useState("0.05");
  const [tokCheck, setTokCheck] = useState<{ ok: boolean; msg: string }>();
  const [bound, setBound] = useState<BoundPolicy>();
  const [liqDone, setLiqDone] = useState(false);

  useEffect(() => {
    if (net.isLocal && w.local && !tok0 && !tok1) {
      setTok0(w.local.token0);
      setTok1(w.local.token1);
    }
  }, [net.isLocal, w.local, tok0, tok1]);

  const proc = isAddress(processor) ? (processor as Address) : undefined;

  const [readErr, setReadErr] = useState<string>();
  const refresh = useCallback(async () => {
    if (!w.account) return;
    const account = w.account;
    const c = publicClient(net);
    const next: Chain = {};
    setReadErr(undefined);
    try {
      // bounded retries; a failure is SHOWN (with a Retry button), never silently left as a disabled step
      const [deployFee, protocolFee, bemBalance, okbBalance, allowFactory] = await withRetry(() =>
        Promise.all([
          c.readContract({ address: ADDR.tapeoutFactory, abi: factoryAbi, functionName: "deployFee" }),
          c.readContract({ address: ADDR.tapeoutFactory, abi: factoryAbi, functionName: "protocolFee" }),
          c.readContract({ address: ADDR.bem, abi: erc20Abi, functionName: "balanceOf", args: [account] }),
          c.getBalance({ address: account }),
          c.readContract({ address: ADDR.bem, abi: erc20Abi, functionName: "allowance", args: [account, ADDR.tapeoutFactory] }),
        ]),
      );
      Object.assign(next, { deployFee, protocolFee, bemBalance, okbBalance, allowFactory });
      if (proc) {
        // isCPU first: for an address that is not a TapeOut processor, transistors() reverts by design
        const isCpu = await withRetry(() => c.readContract({ address: ADDR.tapeoutFactory, abi: factoryAbi, functionName: "isCPU", args: [proc] }));
        next.isCpu = isCpu;
        if (isCpu) {
          const [transistors, tapeoutFee] = await withRetry(() =>
            Promise.all([
              c.readContract({ address: proc, abi: circuitsAbi, functionName: "transistors" }),
              c.readContract({ address: proc, abi: circuitsAbi, functionName: "TAPEOUT_FEE" }),
            ]),
          );
          const [mintPrice, gatesHeld, allowTransistors] = await withRetry(() =>
            Promise.all([
              c.readContract({ address: transistors, abi: transistorsAbi, functionName: "mintPrice" }),
              c.readContract({ address: transistors, abi: transistorsAbi, functionName: "balanceOf", args: [account, 0n] }),
              c.readContract({ address: ADDR.bem, abi: erc20Abi, functionName: "allowance", args: [account, transistors] }),
            ]),
          );
          Object.assign(next, { transistors, tapeoutFee, mintPrice, gatesHeld, allowTransistors });
        }
      }
    } catch (e) {
      setReadErr(explainError(e));
    }
    setS(next);
  }, [w.account, net, proc]);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // verify publication whenever a circuit id is known
  useEffect(() => {
    if (!proc || circuitId === undefined || !compiled) return;
    readCircuit(net, proc, circuitId)
      .then((c) => {
        const ok = bytesEqual(c.netlist, compiled.netlist) && c.nIn === compiled.nIn && c.nOut === 1 && c.nState === 0;
        setPubCheck({ ok, msg: ok ? `Circuit ${circuitId} on-chain is byte-identical to the compiled policy (${c.gates} gates, hash ${c.netlistHash.slice(0, 10)}…).` : `Circuit ${circuitId} exists but does not match this policy.` });
      })
      .catch(() => setPubCheck({ ok: false, msg: `Circuit ${circuitId} was not found on this processor.` }));
  }, [proc, circuitId, compiled, net]);

  const key: PoolKey | undefined = useMemo(() => {
    if (!hook || !isAddress(tok0) || !isAddress(tok1) || tok0.toLowerCase() === tok1.toLowerCase()) return undefined;
    const [c0, c1] = tok0.toLowerCase() < tok1.toLowerCase() ? [tok0, tok1] : [tok1, tok0];
    const t = FEE_TIERS[feeIdx];
    return { currency0: c0 as Address, currency1: c1 as Address, fee: t.fee, tickSpacing: t.tickSpacing, hooks: hook };
  }, [hook, tok0, tok1, feeIdx]);
  const poolId = key ? poolIdOf(key) : undefined;

  // token decimals must equal the policy's declared decimals, or the units would be wrong
  useEffect(() => {
    if (!key) return setTokCheck(undefined);
    const c = publicClient(net);
    const read = (a: Address) => Promise.all([c.readContract({ address: a, abi: erc20Abi, functionName: "symbol" }), c.readContract({ address: a, abi: erc20Abi, functionName: "decimals" })]);
    Promise.all([read(key.currency0), read(key.currency1)])
      .then(([[s0, d0], [s1, d1]]) => {
        const ok = d0 === cfg.token0.decimals && d1 === cfg.token1.decimals;
        setTokCheck({
          ok,
          msg: ok
            ? `token0 = ${s0} (${d0} decimals), token1 = ${s1} (${d1} decimals): matches the policy.`
            : `On-chain decimals are ${s0}: ${d0}, ${s1}: ${d1}, but the policy assumes ${cfg.token0.decimals} and ${cfg.token1.decimals}. Fix the token units in the Studio.`,
        });
      })
      .catch(() => setTokCheck({ ok: false, msg: "Could not read both tokens on this network." }));
  }, [key, net, cfg.token0.decimals, cfg.token1.decimals]);

  // existing binding for this pool?
  useEffect(() => {
    if (!hook || !poolId) return;
    readPolicy(net, hook, poolId).then(setBound).catch(() => setBound(undefined));
  }, [hook, poolId, net]);

  if (issues.length || !compiled) {
    return (
      <Notice tone="fail" title="The policy configuration is invalid">
        Fix it in the <Link className="underline" href={`/studio?${query}`}>Policy Studio</Link> first.
      </Notice>
    );
  }

  const gatesNeeded = BigInt(compiled.gates);
  const gatesToMint = s.gatesHeld !== undefined && s.gatesHeld < gatesNeeded ? gatesNeeded - s.gatesHeld : 0n;
  const mintCost = s.mintPrice !== undefined && s.protocolFee !== undefined && gatesToMint > 0n ? gatesToMint * s.mintPrice + s.protocolFee : 0n;
  const published = pubCheck?.ok === true;
  const units = { u0: unitRaw(cfg.token0), u1: unitRaw(cfg.token1) };
  let sqrtPrice: bigint | undefined;
  let priceErr: string | undefined;
  try {
    sqrtPrice = priceToSqrtX96(price, cfg.token0.decimals, cfg.token1.decimals);
  } catch (e) {
    priceErr = (e as Error).message;
  }
  const bindingOk = bound && proc && circuitId !== undefined && bound.processor.toLowerCase() === proc.toLowerCase() && bound.circuitId === circuitId && bound.netlistHash === netlistHash(compiled.netlist) && bound.unit0 === units.u0 && bound.unit1 === units.u1;

  const setUrl = (p: string, id?: bigint) => {
    const q = new URLSearchParams(query);
    q.set("processor", p);
    if (id !== undefined) q.set("circuit", id.toString());
    window.history.replaceState(null, "", `?${q.toString()}`);
  };

  return (
    <div className="grid grid-cols-1 gap-6 lg:grid-cols-[minmax(0,4fr)_minmax(0,8fr)]">
      <aside className="flex flex-col gap-6 lg:sticky lg:top-20 lg:self-start">
        <Card title="Policy">
          <div className="space-y-1.5 text-sm text-ink-2">
            {describe(cfg).slice(0, 2).map((t, i) => (
              <p key={i}>{t}</p>
            ))}
          </div>
          <div className="mt-4">
            <KV
              rows={[
                ["Gates", <span key="g" className="num">{compiled.gates}</span>],
                ["Inputs", <span key="i" className="num">{compiled.nIn}</span>],
                ["Hash", <Hash key="h" value={netlistHash(compiled.netlist)} />],
              ]}
            />
          </div>
          <Link href={`/studio?${query}`} className="mt-3 inline-block text-xs underline">
            Edit policy
          </Link>
        </Card>
        <Card title="Requirements">
          <KV
            rows={[
              ["Network", <span key="n">{net.label} {net.isLocal ? <Badge tone="local">local</Badge> : null}</span>],
              ["Hook", hook ? <Hash key="h" value={hook} href={explorerAddress(net, hook)} /> : <span key="h" className="text-reject">not deployed on {net.label}</span>],
              ["Account", w.account ? <Hash key="a" value={w.account} /> : "not connected"],
              ["OKB", s.okbBalance !== undefined ? <span key="o" className="num">{formatUnits(s.okbBalance, 18)}</span> : "—"],
              ["BEM", s.bemBalance !== undefined ? <span key="b" className="num">{formatUnits(s.bemBalance, 8)}</span> : "—"],
            ]}
          />
          <p className="mt-3 text-xs leading-relaxed text-ink-3">
            Expected spend for a new processor and this circuit: {s.deployFee !== undefined ? bem(s.deployFee) : "deploy fee"} (processor) +{" "}
            {s.protocolFee !== undefined ? `${compiled.gates} × mint price + ${bem(s.protocolFee)}` : "gates"} (gates) + 0.0013 OKB (tape-out, read from the processor) + gas.
          </p>
        </Card>
      </aside>

      <ol className="flex flex-col gap-4">
        {!hook && (
          <Notice tone={net.isLocal ? "local" : "neutral"} title={`The policy hook is not deployed on ${net.label}`}>
            {net.isLocal ? "Start the local fork with scripts\\local-fork.ps1, then reload." : "A mainnet deployment needs explicit approval. Use the local fork for the demo."}
          </Notice>
        )}

        {readErr && (
          <Notice tone="fail" title={`Could not read the chain state needed for these steps (${net.label})`}>
            <p>{readErr}</p>
            <div className="mt-2">
              <Button variant="secondary" onClick={() => refresh()} data-testid="publish-retry">
                Retry
              </Button>
            </div>
          </Notice>
        )}

        {/* 1. processor */}
        <li className="rounded-lg border border-rule bg-surface px-5 py-4 text-sm">
          <p className="mb-3 font-semibold">TapeOut processor</p>
          <div className="flex flex-wrap gap-4">
            <label className="flex items-center gap-2">
              <input type="radio" checked={mode === "new"} onChange={() => setMode("new")} /> Create a new processor
            </label>
            <label className="flex items-center gap-2">
              <input type="radio" checked={mode === "existing"} onChange={() => setMode("existing")} data-testid="proc-existing" /> Use an existing processor
            </label>
          </div>
          {mode === "existing" && (
            <div className="mt-3">
              <Field label="Processor (circuits contract) address" htmlFor="proc">
                <input id="proc" className={inputCls} value={processor} onChange={(e) => setProcessor(e.target.value.trim())} placeholder="0x…" data-testid="proc-input" />
              </Field>
              {proc && s.isCpu === false && <p className="mt-2 text-reject">This address is not recognised by the TapeOut factory.</p>}
              {proc && s.isCpu && <p className="mt-2 text-signal">Recognised by the TapeOut factory. You hold {s.gatesHeld?.toString() ?? "…"} NAND gates on it.</p>}
            </div>
          )}
        </li>

        {mode === "new" && (
          <>
            <TxStep
              n={1}
              testId="step-approve-factory"
              title="Allow the factory to take the processor fee"
              status={proc || (s.deployFee !== undefined && s.allowFactory !== undefined && s.allowFactory >= s.deployFee) ? "skipped" : undefined}
              disabled={!s.deployFee || !hook}
              prepare={async () => ({
                address: ADDR.bem,
                abi: erc20Abi,
                functionName: "approve",
                args: [ADDR.tapeoutFactory, s.deployFee!],
                summary: `Approve the TapeOut factory to spend ${bem(s.deployFee!)} (exactly the processor deploy fee).`,
              })}
              onDone={refresh}
            />
            <TxStep
              n={2}
              testId="step-create-cpu"
              title="Create your TapeOut processor"
              status={proc ? "done" : undefined}
              doneContent={proc && <p className="text-signal">Processor <Hash value={proc} /> {s.isCpu ? "is recognised by the TapeOut factory." : "created; checking the factory…"}</p>}
              disabled={!s.deployFee || (s.allowFactory ?? 0n) < (s.deployFee ?? 1n)}
              disabledReason="Approve the deploy fee first."
              prepare={async () => ({
                address: ADDR.tapeoutFactory,
                abi: factoryAbi,
                functionName: "createCPU",
                args: [NEW_CPU.name, NEW_CPU.symbol, NEW_CPU.story, NEW_CPU.supply, NEW_CPU.mintPrice],
                summary: `Create processor "${NEW_CPU.name}" (${NEW_CPU.symbol}), gate mint price ${bem(NEW_CPU.mintPrice)}.`,
                costs: [`${bem(s.deployFee!)} deploy fee`],
              })}
              onDone={async ({ result }) => {
                const [, circuits] = result as [Address, Address];
                setProcessor(circuits);
                setUrl(circuits);
              }}
            />
          </>
        )}

        {proc && s.isCpu && (
          <>
            <TxStep
              n={3}
              testId="step-approve-gates"
              title={`Allow the gate contract to take ${gatesToMint > 0n ? bem(mintCost) : "BEM"}`}
              status={gatesToMint === 0n || (s.allowTransistors ?? 0n) >= mintCost ? "skipped" : undefined}
              disabled={!s.transistors}
              prepare={async () => ({
                address: ADDR.bem,
                abi: erc20Abi,
                functionName: "approve",
                args: [s.transistors!, mintCost],
                summary: `Approve ${bem(mintCost)}: ${gatesToMint} gates × ${bem(s.mintPrice!)} + ${bem(s.protocolFee!)} protocol fee.`,
              })}
              onDone={refresh}
            />
            <TxStep
              n={4}
              testId="step-mint"
              title={`Acquire ${compiled.gates} NAND gates`}
              status={gatesToMint === 0n ? "skipped" : undefined}
              disabled={(s.allowTransistors ?? 0n) < mintCost}
              disabledReason="Approve the gate cost first."
              prepare={async () => ({
                address: s.transistors!,
                abi: transistorsAbi,
                functionName: "mint",
                args: [0n, gatesToMint],
                summary: `Mint ${gatesToMint} NAND gates (transistor id 0). You hold ${s.gatesHeld}; the circuit needs ${gatesNeeded}.`,
                costs: [bem(mintCost)],
              })}
              onDone={refresh}
            />
            <TxStep
              n={5}
              testId="step-tapeout"
              title="Publish the circuit (tapeout)"
              status={published ? "done" : undefined}
              disabled={(s.gatesHeld ?? 0n) < gatesNeeded || s.tapeoutFee === undefined}
              disabledReason={`You need ${gatesNeeded} gates.`}
              prepare={async () => ({
                address: proc,
                abi: circuitsAbi,
                functionName: "tapeout",
                args: [netlistHex(compiled.netlist), compiled.nIn, 1],
                value: s.tapeoutFee,
                summary: `Publish the ${compiled.gates}-gate netlist (${compiled.netlist.length} bytes) with ${compiled.nIn} inputs and 1 output. It can never be edited.`,
                costs: [`${compiled.gates} NAND gates`],
              })}
              onDone={async ({ result }) => {
                const id = result as bigint;
                setCircuitId(id);
                setUrl(proc, id);
                refresh();
              }}
              doneContent={pubCheck && <p className="text-signal">{pubCheck.msg}</p>}
            >
              {circuitId !== undefined && !published && pubCheck && <p className="mb-2 text-reject">{pubCheck.msg}</p>}
              <details className="mb-3">
                <summary className="cursor-pointer text-xs text-ink-2">Already published? Enter the circuit id</summary>
                <input aria-label="Existing circuit id" className={`${inputCls} mt-2 max-w-40`} placeholder="id" onChange={(e) => /^\d+$/.test(e.target.value) && setCircuitId(BigInt(e.target.value))} />
              </details>
            </TxStep>
          </>
        )}

        {/* pool parameters */}
        <li className="rounded-lg border border-rule bg-surface px-5 py-4 text-sm">
          <p className="mb-3 font-semibold">Pool to create</p>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Token A" htmlFor="t0">
              <input id="t0" className={inputCls} value={tok0} onChange={(e) => setTok0(e.target.value.trim())} placeholder="0x…" />
            </Field>
            <Field label="Token B" htmlFor="t1">
              <input id="t1" className={inputCls} value={tok1} onChange={(e) => setTok1(e.target.value.trim())} placeholder="0x…" />
            </Field>
            <Field label="Fee tier" htmlFor="fee">
              <select id="fee" className={inputCls} value={feeIdx} onChange={(e) => setFeeIdx(Number(e.target.value))}>
                {FEE_TIERS.map((t, i) => (
                  <option key={t.fee} value={i}>
                    {t.label} · tick spacing {t.tickSpacing}
                  </option>
                ))}
              </select>
            </Field>
            <Field label={`Initial price: 1 ${cfg.token0.symbol} = ? ${cfg.token1.symbol}`} htmlFor="price" error={priceErr}>
              <input id="price" className={inputCls} value={price} onChange={(e) => setPrice(e.target.value.trim())} aria-invalid={!!priceErr} />
            </Field>
          </div>
          {tokCheck && <p className={`mt-3 ${tokCheck.ok ? "text-signal" : "text-reject"}`}>{tokCheck.msg}</p>}
          {poolId && (
            <p className="mt-2 text-xs text-ink-3">
              Pool id <Hash value={poolId} />
            </p>
          )}
        </li>

        <TxStep
          n={6}
          testId="step-bind"
          title="Bind the policy and create the pool (one transaction)"
          status={bound ? "done" : undefined}
          disabled={!published || !key || !sqrtPrice || !tokCheck?.ok || !hook}
          disabledReason="Requires a published, verified circuit, valid pool tokens matching the policy decimals, and a price."
          prepare={async () => ({
            address: hook!,
            abi: hookAbi,
            functionName: "bindAndInitialize",
            args: [key!, sqrtPrice!, proc!, circuitId!, units.u0, units.u1],
            summary: `Create the ${cfg.token0.symbol}/${cfg.token1.symbol} pool and bind circuit ${circuitId} permanently. unit0 = ${cfg.token0.unit} ${cfg.token0.symbol}, unit1 = ${cfg.token1.unit} ${cfg.token1.symbol}.`,
          })}
          onDone={async () => {
            setBound(await readPolicy(net, hook!, poolId!));
          }}
          doneContent={
            bound && (
              <div className="flex flex-col gap-2" data-testid="binding-result">
                <p className={bindingOk ? "text-signal" : "text-reject"}>
                  {bindingOk ? "Binding verified: the hook stores this processor, circuit, netlist hash and units." : "A policy is bound to this pool, but it is not the one on this page."}
                </p>
                <KV
                  rows={[
                    ["Creator", <Hash key="c" value={bound.creator} />],
                    ["Processor / circuit", <span key="p"><Hash value={bound.processor} /> · #{bound.circuitId.toString()}</span>],
                    ["Netlist hash", <Hash key="h" value={bound.netlistHash} />],
                    ["Created", new Date(Number(bound.initTime) * 1000).toLocaleString()],
                  ]}
                />
              </div>
            )
          }
        />

        {net.isLocal && w.local && key && (
          <TxStep
            n={7}
            testId="step-liquidity"
            title="Add demo liquidity (local fork only)"
            status={liqDone ? "done" : undefined}
            disabled={!bound}
            disabledReason="Create the pool first."
            prepare={async () => {
              const [lo, hi] = fullRangeTicks(key.tickSpacing);
              return {
                address: w.local!.liquidityRouter,
                abi: liquidityRouterAbi,
                functionName: "modifyLiquidity",
                args: [key, { tickLower: lo, tickUpper: hi, liquidityDelta: parseUnits("0.5", 18), salt: "0x0000000000000000000000000000000000000000000000000000000000000000" }, "0x"],
                summary: "Add full-range liquidity through v4-core's PoolModifyLiquidityTest router (a test router, deployed only on the local fork).",
                costs: ["demo tokens minted locally"],
              };
            }}
            onDone={() => setLiqDone(true)}
          />
        )}

        {bound && poolId && (
          <Notice tone="pass" title="Pool created with a permanent policy">
            <Link href={`/explorer?pool=${poolId}`} className="underline" data-testid="open-pool">
              Open the pool page
            </Link>{" "}
            to try swaps against the policy{net.isLocal ? " and move local time forward" : ""}.
          </Notice>
        )}
      </ol>
    </div>
  );
}

