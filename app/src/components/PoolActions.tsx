"use client";

/**
 * Liquidity and trading for a policy-bound pool, through the OFFICIAL Uniswap v4 periphery on X Layer:
 * PositionManager (positions are NFTs owned by the user's wallet: no custody here), Universal Router 2.1.2
 * (swaps), V4Quoter (quotes; also runs the hook, so a policy rejection is known before any transaction) and
 * Permit2 (exact-amount, 30-minute approvals). Every transaction goes through TxStep: explicit review,
 * simulation, re-simulation immediately before signing, and nothing is sent automatically.
 */
import { useCallback, useEffect, useMemo, useState } from "react";
import { formatUnits, numberToHex, parseEventLogs, parseUnits, type Address, type Hex, type TransactionReceipt } from "viem";
import { erc20Abi } from "@/lib/abis";
import { explorerTx } from "@/lib/chains";
import { simulate } from "@/lib/netlist";
import { explainError, isPolicyRejection, publicClient, scanEvents, type OnchainCircuit, type PoolKey } from "@/lib/onchain";
import { deriveInput, explain, type PolicyConfig } from "@/lib/policy";
import {
  amountsForLiquidity,
  decodePositionInfo,
  encodeMint,
  encodeRemove,
  erc20TransferAbi,
  fullRange,
  liquidityForAmounts,
  MAX_UINT128,
  permit2Abi,
  permitExpiry,
  positionManagerAbi,
  priceAtTick,
  quoterAbi,
  swapExecuteArgs,
  tickForPrice,
  UNISWAP,
  universalRouterAbi,
  withSlippageDown,
  withSlippageUp,
  type SwapSpec,
} from "@/lib/uniswap";
import { useWallet } from "@/lib/wallet";
import { Badge, Button, Card, Field, Hash, KV, Notice, Verdict, cx, inputCls } from "./ui";
import { TxStep } from "./TxStep";

export interface TokenInfo {
  address: Address;
  symbol: string;
  decimals: number;
}

const fmt = (v: bigint, t: TokenInfo) => `${Number(formatUnits(v, t.decimals)).toLocaleString(undefined, { maximumFractionDigits: 6 })} ${t.symbol}`;

function parseAmount(s: string, decimals: number): bigint | undefined {
  try {
    const v = /^\d+(\.\d+)?$/.test(s) ? parseUnits(s, decimals) : undefined;
    return v && v > 0n ? v : undefined;
  } catch {
    return undefined;
  }
}

function parseBps(pct: string): number | undefined {
  const v = Number(pct);
  if (!Number.isFinite(v) || v < 0 || v > 50) return undefined;
  return Math.round(v * 100);
}

/** Net token movements of `who` in a receipt, from the tokens' own Transfer events (no extra RPC reads). */
function deltasFromReceipt(receipt: TransactionReceipt, who: Address, tokens: TokenInfo[]): bigint[] {
  const logs = parseEventLogs({ abi: erc20TransferAbi, logs: receipt.logs, eventName: "Transfer" });
  return tokens.map((t) =>
    logs
      .filter((l) => l.address.toLowerCase() === t.address.toLowerCase())
      .reduce((acc, l) => acc + (l.args.to.toLowerCase() === who.toLowerCase() ? l.args.value : 0n) - (l.args.from.toLowerCase() === who.toLowerCase() ? l.args.value : 0n), 0n),
  );
}

function useBalances(tokens: TokenInfo[], refresh: number): bigint[] | undefined {
  const w = useWallet();
  const [b, setB] = useState<bigint[]>();
  useEffect(() => {
    setB(undefined);
    if (!w.account) return;
    const c = publicClient(w.network);
    Promise.all(tokens.map((t) => c.readContract({ address: t.address, abi: erc20Abi, functionName: "balanceOf", args: [w.account!] })))
      .then(setB)
      .catch(() => setB(undefined));
  }, [w.account, w.network, tokens, refresh]);
  return b;
}

function Balances({ tokens, balances }: { tokens: TokenInfo[]; balances?: bigint[] }) {
  const w = useWallet();
  if (!w.account) return <p className="text-xs text-ink-3">Connect a wallet to see balances.</p>;
  return (
    <p className="text-xs text-ink-3" data-testid="balances">
      Your balances: {balances ? tokens.map((t, i) => fmt(balances[i], t)).join(" · ") : "reading…"}
    </p>
  );
}

/**
 * The two approvals Uniswap's periphery needs to pull `amount` of `token` for `spender`:
 * ERC-20 approve(Permit2, amount) then Permit2.approve(token, spender, amount, now + 30 min).
 * Exact amounts, short expiry: no standing approvals. Steps already satisfied show "not needed".
 */
function ApprovalSteps({ token, spender, spenderLabel, amount, start, testId }: { token: TokenInfo; spender: Address; spenderLabel: string; amount: bigint; start: number; testId: string }) {
  const w = useWallet();
  const [state, setState] = useState<{ erc20: boolean; permit2: boolean }>();
  const [tick, setTick] = useState(0);
  useEffect(() => {
    setState(undefined);
    if (!w.account) return;
    const c = publicClient(w.network);
    Promise.all([
      c.readContract({ address: token.address, abi: erc20Abi, functionName: "allowance", args: [w.account, UNISWAP.permit2] }),
      c.readContract({ address: UNISWAP.permit2, abi: permit2Abi, functionName: "allowance", args: [w.account, token.address, spender] }),
      c.getBlock(),
    ])
      .then(([a, [p, exp], blk]) => setState({ erc20: a >= amount, permit2: p >= amount && BigInt(exp) > blk.timestamp + 120n }))
      .catch(() => setState(undefined));
  }, [w.account, w.network, token.address, spender, amount, tick]);
  const human = fmt(amount, token);
  return (
    <>
      <TxStep
        key={`e${amount}`}
        n={start}
        title={`Allow Permit2 to move ${human}`}
        status={state?.erc20 ? "skipped" : undefined}
        disabled={!state}
        disabledReason={w.account && !state ? "Reading allowance…" : undefined}
        testId={`${testId}-erc20`}
        prepare={async () => ({
          address: token.address,
          abi: erc20Abi,
          functionName: "approve",
          args: [UNISWAP.permit2, amount],
          summary: `${token.symbol}.approve(Permit2, ${human}): the exact amount, not unlimited.`,
        })}
        onDone={() => setTick((t) => t + 1)}
      />
      <TxStep
        key={`p${amount}`}
        n={start + 1}
        title={`Permit2: allow the ${spenderLabel} to use ${human} for 30 minutes`}
        status={state?.permit2 ? "skipped" : undefined}
        disabled={!state}
        testId={`${testId}-permit2`}
        prepare={async () => {
          const blk = await publicClient(w.network).getBlock();
          return {
            address: UNISWAP.permit2,
            abi: permit2Abi,
            functionName: "approve",
            args: [token.address, spender, amount, Number(permitExpiry(blk.timestamp))],
            summary: `Permit2.approve(${token.symbol}, ${spenderLabel}, ${human}, expires in 30 min of chain time).`,
          };
        }}
        onDone={() => setTick((t) => t + 1)}
      />
    </>
  );
}

// ================================================================================================ trade

interface Quote {
  forKey: string;
  /** true: quoted; false: rejected by the policy; undefined: failed for another reason */
  allow: boolean | undefined;
  reason?: string;
  /** exact-in: expected output; exact-out: required input (raw) */
  other?: bigint;
  gas?: bigint;
}

export function Trade({ poolKey, cfg, circuit, minutes, tokens, onChanged }: { poolKey: PoolKey; cfg: PolicyConfig; circuit: OnchainCircuit; minutes: number; tokens: TokenInfo[]; onChanged: () => void }) {
  const w = useWallet();
  const net = w.network;
  const [zeroForOne, setZf] = useState(true);
  const [exactInput, setEx] = useState(true);
  const [amount, setAmount] = useState("50");
  const [slip, setSlip] = useState("0.5");
  const [deadlineMin, setDeadlineMin] = useState(10);
  const [q, setQ] = useState<Quote>();
  const [quoting, setQuoting] = useState(false);
  const [done, setDone] = useState<{ hash: Hex; deltas: bigint[] }>();
  const [refresh, setRefresh] = useState(0);
  const [warp, setWarp] = useState(15);
  const balances = useBalances(tokens, refresh);

  const [tIn, tOut] = zeroForOne ? [tokens[0], tokens[1]] : [tokens[1], tokens[0]];
  const specToken = exactInput ? tIn : tOut;
  const raw = parseAmount(amount, specToken.decimals);
  const bps = parseBps(slip);
  const formKey = `${zeroForOne}|${exactInput}|${raw}|${bps}|${refresh}`;
  const quote = q?.forKey === formKey ? q : undefined;

  // Local NAND evaluation of the same circuit (no chain): what the policy should say.
  const derived = raw !== undefined ? deriveInput(cfg, { zeroForOne, exactInput, amountRaw: raw, minutesSinceCreation: minutes }, circuit.nIn) : undefined;
  const local = derived ? simulate(circuit.netlist, circuit.nIn, 1, derived.bytes).outputs[0] : undefined;
  const why = derived ? explain(cfg.params, derived.size, { zeroForOne, exactInput, minutesSinceCreation: minutes }) : undefined;

  const spec: SwapSpec | undefined =
    quote?.allow && quote.other !== undefined && raw !== undefined && bps !== undefined
      ? { key: poolKey, zeroForOne, exactInput, amount: raw, limit: exactInput ? withSlippageDown(quote.other, bps) : withSlippageUp(quote.other, bps) }
      : undefined;
  const inputMax = spec ? (exactInput ? spec.amount : spec.limit) : undefined;

  const getQuote = async () => {
    if (raw === undefined) return;
    setQuoting(true);
    setDone(undefined);
    const key = formKey;
    try {
      const { result } = await publicClient(net).simulateContract({
        address: UNISWAP.quoter,
        abi: quoterAbi,
        functionName: exactInput ? "quoteExactInputSingle" : "quoteExactOutputSingle",
        args: [{ poolKey, zeroForOne, exactAmount: raw, hookData: "0x" }],
        account: w.account,
      });
      setQ({ forKey: key, allow: true, other: result[0], gas: result[1] });
    } catch (e) {
      setQ({ forKey: key, allow: isPolicyRejection(e) ? false : undefined, reason: explainError(e) });
    } finally {
      setQuoting(false);
    }
  };

  const advance = async () => {
    const rpc = net.chain.rpcUrls.default.http[0];
    const post = (method: string, params: unknown[]) => fetch(rpc, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
    await post("evm_increaseTime", [numberToHex(warp * 60)]);
    await post("evm_mine", []);
    setQ(undefined);
    setRefresh((r) => r + 1);
    onChanged();
  };

  const swapBalanceOk = inputMax === undefined || !balances ? true : balances[zeroForOne ? 0 : 1] >= inputMax;

  return (
    <Card title="Trade" aside={<Badge tone={net.isLocal ? "local" : "info"}>{net.isLocal ? "local fork" : net.label}</Badge>}>
      <p className="mb-4 text-sm text-ink-2">
        Swaps go through Uniswap&apos;s official Universal Router. The quote runs the real swap path in simulation, hook included, so a swap the
        pool&apos;s circuit rejects is caught here and no transaction is created.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Direction" htmlFor="e-dir">
          <select id="e-dir" className={inputCls} value={zeroForOne ? "1" : "0"} onChange={(e) => setZf(e.target.value === "1")} data-testid="enf-dir">
            <option value="1">
              Sell {tokens[0].symbol} for {tokens[1].symbol}
            </option>
            <option value="0">
              Sell {tokens[1].symbol} for {tokens[0].symbol}
            </option>
          </select>
        </Field>
        <Field label="Type" htmlFor="e-type">
          <select id="e-type" className={inputCls} value={exactInput ? "in" : "out"} onChange={(e) => setEx(e.target.value === "in")} data-testid="enf-type">
            <option value="in">Exact input</option>
            <option value="out">Exact output</option>
          </select>
        </Field>
        <div className="sm:col-span-2">
        <Field label={`Amount (${specToken.symbol}, ${exactInput ? "you pay" : "you receive"})`} htmlFor="e-amt">
          <input id="e-amt" inputMode="decimal" className={cx(inputCls, "py-3 font-mono text-lg")} value={amount} onChange={(e) => setAmount(e.target.value.trim())} data-testid="enf-amount" aria-invalid={amount !== "" && raw === undefined} />
        </Field>
        </div>
        <Field label="Slippage tolerance (%)" htmlFor="e-slip" error={bps === undefined ? "0 to 50" : undefined}>
          <input id="e-slip" className={inputCls} value={slip} onChange={(e) => setSlip(e.target.value.trim())} data-testid="enf-slippage" />
        </Field>
        <Field label="Deadline (minutes)" htmlFor="e-dl">
          <input id="e-dl" type="number" min={1} max={60} className={inputCls} value={deadlineMin} onChange={(e) => setDeadlineMin(Math.min(60, Math.max(1, Number(e.target.value) || 1)))} data-testid="enf-deadline" />
        </Field>
      </div>
      <div className="mt-3">
        <Balances tokens={tokens} balances={balances} />
      </div>

      {derived && why && (
        <div className={cx("mt-4 rounded-lg border p-3 text-sm", local ? "border-signal-line bg-signal-soft/60" : "border-reject-line bg-reject-soft/60")}>
          <div className="flex flex-wrap items-center gap-2">
            <span className="text-ink-3">Policy, evaluated locally on the published netlist at minute {minutes.toLocaleString()}:</span>
            <Verdict allow={local} />
            <span className="text-ink-3">size {derived.size.toLocaleString()} units</span>
          </div>
          <ul className="mt-2 space-y-1 text-[13px]">
            {why.checks.map((c) => (
              <li key={c.label} className={c.pass ? "text-ink" : "text-ink-3"}>
                <span aria-hidden className={cx("mr-1.5 font-mono", c.pass ? "text-signal" : "text-reject")}>{c.pass ? "✓" : "✕"}</span>
                <span className="sr-only">{c.pass ? "met:" : "not met:"}</span>
                {c.label}
              </li>
            ))}
          </ul>
        </div>
      )}

      <div className="mt-4 flex flex-wrap gap-2">
        <Button variant="secondary" onClick={getQuote} disabled={raw === undefined || bps === undefined || quoting} data-testid="enf-check">
          {quoting ? "Quoting…" : "Get quote (no transaction)"}
        </Button>
      </div>

      {quote && (
        <div className="mt-4" data-testid="enf-result" data-allow={String(quote.allow)}>
          {quote.allow === true && quote.other !== undefined && spec && (
            <Notice tone="pass" title="Allowed by the pool's policy: quote from the on-chain Quoter">
              {exactInput ? (
                <>
                  Pay {fmt(spec.amount, tIn)}, expected {fmt(quote.other, tOut)}; minimum {fmt(spec.limit, tOut)} at {slip}% slippage.
                </>
              ) : (
                <>
                  Receive {fmt(spec.amount, tOut)}, expected cost {fmt(quote.other, tIn)}; maximum {fmt(spec.limit, tIn)} at {slip}% slippage.
                </>
              )}
            </Notice>
          )}
          {quote.allow === false && (
            <Notice tone="fail" title="Rejected by the pool's policy">
              {quote.reason}. No transaction was created; your balances are unchanged.
            </Notice>
          )}
          {quote.allow === undefined && <Notice tone="fail" title="Quote failed for another reason">{quote.reason}</Notice>}
          {quote.allow !== undefined && local !== undefined && quote.allow !== local && <p className="mt-2 text-xs text-reject">On-chain result differs from the local evaluation.</p>}
        </div>
      )}

      {spec && inputMax !== undefined && !done && (
        <ol className="mt-4 flex flex-col gap-3" key={formKey}>
          {!swapBalanceOk && <Notice tone="fail">Insufficient {tIn.symbol}: up to {fmt(inputMax, tIn)} is needed.</Notice>}
          <ApprovalSteps token={tIn} spender={UNISWAP.universalRouter} spenderLabel="Universal Router" amount={inputMax} start={1} testId="step-swap" />
          <TxStep
            n={3}
            title="Swap"
            testId="step-swap"
            disabled={!swapBalanceOk}
            prepare={async () => {
              const blk = await publicClient(net).getBlock();
              return {
                address: UNISWAP.universalRouter,
                abi: universalRouterAbi,
                functionName: "execute",
                args: swapExecuteArgs(spec, blk.timestamp + BigInt(deadlineMin * 60)),
                summary: exactInput
                  ? `Swap exactly ${fmt(spec.amount, tIn)} for at least ${fmt(spec.limit, tOut)}, deadline ${deadlineMin} min (chain time).`
                  : `Swap at most ${fmt(spec.limit, tIn)} for exactly ${fmt(spec.amount, tOut)}, deadline ${deadlineMin} min (chain time).`,
                costs: [`up to ${fmt(inputMax, tIn)}`],
              };
            }}
            onDone={({ receipt, hash }) => {
              setDone({ hash, deltas: deltasFromReceipt(receipt, w.account!, tokens) });
              setRefresh((r) => r + 1);
              onChanged();
            }}
          />
        </ol>
      )}

      {done && (
        <div className="mt-4" data-testid="swap-result">
          <Notice tone="pass" title="Swap executed">
            Balance changes (from the receipt&apos;s Transfer events):{" "}
            {tokens.map((t, i) => `${done.deltas[i] >= 0n ? "+" : "−"}${fmt(done.deltas[i] >= 0n ? done.deltas[i] : -done.deltas[i], t)}`).join(", ")}. Tx{" "}
            <Hash value={done.hash} href={explorerTx(net, done.hash)} /> {net.isLocal && "(local fork transaction, not on mainnet)"}
          </Notice>
        </div>
      )}

      {net.isLocal && (
        <div className="mt-6 rounded-lg border border-amber-line bg-amber-soft/50 p-4">
          <p className="text-sm font-medium text-amber">Local time control</p>
          <p className="mb-2 text-xs text-ink-3">Moves the local fork&apos;s clock forward (anvil evm_increaseTime). Only possible on a local chain.</p>
          <div className="flex flex-wrap items-center gap-2">
            <input aria-label="Minutes to advance" type="number" min={1} className={`${inputCls} max-w-24`} value={warp} onChange={(e) => setWarp(Math.max(1, Number(e.target.value) || 1))} />
            <Button variant="secondary" onClick={advance} data-testid="enf-warp">
              Advance {warp} min
            </Button>
          </div>
        </div>
      )}
    </Card>
  );
}

// ================================================================================================ liquidity

interface Position {
  tokenId: bigint;
  owner: Address;
  liquidity: bigint;
  tickLower: number;
  tickUpper: number;
}

export function Liquidity({ poolKey, tokens, sqrtPriceX96, fromBlock, onChanged }: { poolKey: PoolKey; tokens: TokenInfo[]; sqrtPriceX96: bigint; fromBlock: bigint; onChanged: () => void }) {
  const w = useWallet();
  const net = w.network;
  const [refresh, setRefresh] = useState(0);
  const balances = useBalances(tokens, refresh);
  const [mode, setMode] = useState<"full" | "custom">("full");
  const [minP, setMinP] = useState("");
  const [maxP, setMaxP] = useState("");
  const [side, setSide] = useState<0 | 1>(0);
  const [amount, setAmount] = useState("");
  const [slip, setSlip] = useState("1");
  const [minted, setMinted] = useState<Position>();
  const bump = () => {
    setRefresh((r) => r + 1);
    onChanged();
  };

  const [d0, d1] = [tokens[0].decimals, tokens[1].decimals];
  const priceNow = (Number(sqrtPriceX96) / 2 ** 96) ** 2 * 10 ** (d0 - d1);
  const bps = parseBps(slip);

  let rangeErr: string | undefined;
  let ticks: [number, number] | undefined;
  try {
    if (mode === "full") ticks = fullRange(poolKey.tickSpacing);
    else if (minP && maxP) {
      const lo = tickForPrice(Number(minP), d0, d1, poolKey.tickSpacing);
      let hi = tickForPrice(Number(maxP), d0, d1, poolKey.tickSpacing);
      if (hi <= lo) hi = lo + poolKey.tickSpacing;
      if (Number(maxP) <= Number(minP)) throw new Error("Max price must be above min price");
      ticks = [lo, hi];
    }
  } catch (e) {
    rangeErr = e instanceof Error ? e.message : String(e);
  }

  const raw = parseAmount(amount, tokens[side].decimals);
  const plan = useMemo(() => {
    if (!ticks || raw === undefined || bps === undefined) return undefined;
    const [lo, hi] = ticks;
    const L = side === 0 ? liquidityForAmounts(sqrtPriceX96, lo, hi, raw, MAX_UINT128) : liquidityForAmounts(sqrtPriceX96, lo, hi, MAX_UINT128, raw);
    if (L === 0n) return { error: `This range does not use ${tokens[side].symbol}: enter the other token's amount.` };
    const need = amountsForLiquidity(sqrtPriceX96, lo, hi, L, true);
    const max0 = need.amount0 === 0n ? 0n : withSlippageUp(need.amount0, bps);
    const max1 = need.amount1 === 0n ? 0n : withSlippageUp(need.amount1, bps);
    return { L, lo, hi, need, max0, max1 };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ticks?.[0], ticks?.[1], raw, bps, side, sqrtPriceX96]);
  const ok = plan && !("error" in plan) ? plan : undefined;
  const short = ok && balances ? [ok.max0 > balances[0], ok.max1 > balances[1]] : [false, false];
  const planKey = ok ? `${ok.L}|${ok.lo}|${ok.hi}|${ok.max0}|${ok.max1}` : "none";

  return (
    <Card title="Liquidity" aside={<Badge tone={net.isLocal ? "local" : "info"}>{net.isLocal ? "local fork" : net.label}</Badge>}>
      <p className="mb-4 text-sm text-ink-2">
        Add liquidity through Uniswap&apos;s official v4 PositionManager. The position is an NFT minted to your own wallet; this app never holds
        tokens. Current price: 1 {tokens[0].symbol} = {priceNow.toPrecision(6)} {tokens[1].symbol}.
      </p>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
        <Field label="Price range" htmlFor="lp-range">
          <select id="lp-range" className={inputCls} value={mode} onChange={(e) => setMode(e.target.value as "full" | "custom")} data-testid="lp-range">
            <option value="full">Full range</option>
            <option value="custom">Custom range</option>
          </select>
        </Field>
        <Field label="Slippage tolerance (%)" htmlFor="lp-slip" error={bps === undefined ? "0 to 50" : undefined}>
          <input id="lp-slip" className={inputCls} value={slip} onChange={(e) => setSlip(e.target.value.trim())} data-testid="lp-slippage" />
        </Field>
        {mode === "custom" && (
          <>
            <Field label={`Min price (${tokens[1].symbol} per ${tokens[0].symbol})`} htmlFor="lp-min">
              <input id="lp-min" className={inputCls} value={minP} onChange={(e) => setMinP(e.target.value.trim())} data-testid="lp-min" />
            </Field>
            <Field label={`Max price (${tokens[1].symbol} per ${tokens[0].symbol})`} htmlFor="lp-max" error={rangeErr}>
              <input id="lp-max" className={inputCls} value={maxP} onChange={(e) => setMaxP(e.target.value.trim())} data-testid="lp-max" />
            </Field>
          </>
        )}
        <Field label="Deposit token" htmlFor="lp-side">
          <select id="lp-side" className={inputCls} value={side} onChange={(e) => setSide(Number(e.target.value) as 0 | 1)} data-testid="lp-side">
            <option value={0}>{tokens[0].symbol}</option>
            <option value={1}>{tokens[1].symbol}</option>
          </select>
        </Field>
        <Field label={`Amount (${tokens[side].symbol})`} htmlFor="lp-amt" hint="The other token's amount is computed from the price and range.">
          <input id="lp-amt" className={inputCls} value={amount} onChange={(e) => setAmount(e.target.value.trim())} data-testid="lp-amount" />
        </Field>
      </div>
      <div className="mt-3">
        <Balances tokens={tokens} balances={balances} />
      </div>

      {plan && "error" in plan && <Notice tone="fail">{plan.error}</Notice>}
      {ok && (
        <div className="mt-4 rounded-lg border border-rule-strong bg-sunken p-3 text-sm" data-testid="lp-estimate">
          <KV
            rows={[
              ["Range", ok.lo === fullRange(poolKey.tickSpacing)[0] && ok.hi === fullRange(poolKey.tickSpacing)[1] ? "Full range" : `${priceAtTick(ok.lo, d0, d1).toPrecision(6)} – ${priceAtTick(ok.hi, d0, d1).toPrecision(6)} (ticks ${ok.lo} … ${ok.hi})`],
              ["Liquidity", <span key="l" className="num">{ok.L.toString()}</span>],
              ["Estimated deposit", `${fmt(ok.need.amount0, tokens[0])} + ${fmt(ok.need.amount1, tokens[1])}`],
              ["Maximum (slippage)", `${fmt(ok.max0, tokens[0])} + ${fmt(ok.max1, tokens[1])}`],
            ]}
          />
          {(short[0] || short[1]) && <p className="mt-2 text-reject">Insufficient balance for the maximum amounts.</p>}
        </div>
      )}

      {ok && !minted && (
        <ol className="mt-4 flex flex-col gap-3" key={planKey}>
          {ok.max0 > 0n && <ApprovalSteps token={tokens[0]} spender={UNISWAP.positionManager} spenderLabel="PositionManager" amount={ok.max0} start={1} testId="step-lp0" />}
          {ok.max1 > 0n && <ApprovalSteps token={tokens[1]} spender={UNISWAP.positionManager} spenderLabel="PositionManager" amount={ok.max1} start={3} testId="step-lp1" />}
          <TxStep
            n={5}
            title="Add liquidity (mint position)"
            testId="step-lp-mint"
            disabled={short[0] || short[1]}
            disabledReason={short[0] || short[1] ? "Insufficient balance." : undefined}
            prepare={async () => {
              const blk = await publicClient(net).getBlock();
              return {
                address: UNISWAP.positionManager,
                abi: positionManagerAbi,
                functionName: "modifyLiquidities",
                args: [encodeMint(poolKey, ok.lo, ok.hi, ok.L, ok.max0, ok.max1, w.account!), blk.timestamp + 600n],
                summary: `Mint a position NFT to your wallet with liquidity ${ok.L}: pays at most ${fmt(ok.max0, tokens[0])} and ${fmt(ok.max1, tokens[1])}. Deadline 10 min (chain time).`,
                costs: [`up to ${fmt(ok.max0, tokens[0])}`, `up to ${fmt(ok.max1, tokens[1])}`],
              };
            }}
            onDone={async ({ receipt }) => {
              const nft = parseEventLogs({ abi: positionManagerAbi, logs: receipt.logs, eventName: "Transfer" }).find(
                (l) => l.address.toLowerCase() === UNISWAP.positionManager.toLowerCase() && l.args.to.toLowerCase() === w.account!.toLowerCase(),
              );
              if (!nft) throw new Error("No position NFT in the receipt");
              const p = await readPosition(net, nft.args.id, poolKey);
              if (!p || p.owner.toLowerCase() !== w.account!.toLowerCase() || p.liquidity !== ok.L) throw new Error("Position verification failed");
              setMinted(p);
              bump();
            }}
          />
        </ol>
      )}
      {minted && (
        <div className="mt-4" data-testid="lp-minted">
          <Notice tone="pass" title={`Position #${minted.tokenId} minted and verified`}>
            Owner: your wallet (read from PositionManager.ownerOf). Liquidity {minted.liquidity.toString()}, ticks {minted.tickLower} … {minted.tickUpper}.{" "}
            <button className="underline" onClick={() => setMinted(undefined)}>
              Add more
            </button>
          </Notice>
        </div>
      )}

      <Positions poolKey={poolKey} tokens={tokens} sqrtPriceX96={sqrtPriceX96} fromBlock={fromBlock} refresh={refresh} onChanged={bump} />
    </Card>
  );
}

async function readPosition(net: ReturnType<typeof useWallet>["network"], tokenId: bigint, poolKey: PoolKey): Promise<Position | undefined> {
  const c = publicClient(net);
  let owner: Address;
  try {
    owner = await c.readContract({ address: UNISWAP.positionManager, abi: positionManagerAbi, functionName: "ownerOf", args: [tokenId] });
  } catch {
    return undefined; // burned or never minted
  }
  const [[k, info], liquidity] = await Promise.all([
    c.readContract({ address: UNISWAP.positionManager, abi: positionManagerAbi, functionName: "getPoolAndPositionInfo", args: [tokenId] }),
    c.readContract({ address: UNISWAP.positionManager, abi: positionManagerAbi, functionName: "getPositionLiquidity", args: [tokenId] }),
  ]);
  const same =
    k.currency0.toLowerCase() === poolKey.currency0.toLowerCase() &&
    k.currency1.toLowerCase() === poolKey.currency1.toLowerCase() &&
    k.fee === poolKey.fee &&
    k.tickSpacing === poolKey.tickSpacing &&
    k.hooks.toLowerCase() === poolKey.hooks.toLowerCase();
  if (!same) return undefined;
  const { tickLower, tickUpper } = decodePositionInfo(info);
  return { tokenId, owner, liquidity, tickLower, tickUpper };
}

function Positions({ poolKey, tokens, sqrtPriceX96, fromBlock, refresh, onChanged }: { poolKey: PoolKey; tokens: TokenInfo[]; sqrtPriceX96: bigint; fromBlock: bigint; refresh: number; onChanged: () => void }) {
  const w = useWallet();
  const net = w.network;
  const [list, setList] = useState<Position[]>();
  const [err, setErr] = useState<string>();
  const [lookup, setLookup] = useState("");
  const [extra, setExtra] = useState<bigint[]>([]);
  const [removed, setRemoved] = useState<{ tokenId: bigint; hash: Hex; deltas: bigint[]; burned: boolean }>();
  const [truncated, setTruncated] = useState<bigint>();

  const load = useCallback(async () => {
    setErr(undefined);
    if (!w.account) return setList(undefined);
    try {
      const c = publicClient(net);
      // NFTs ever sent to this wallet by the PositionManager since the pool was created (events only).
      // Mainnet RPC serves 100-block windows: scanEvents covers the first 20,000 blocks (~5.5 h) after pool creation.
      const scan = await scanEvents(net, (f, t) => c.getContractEvents({ address: UNISWAP.positionManager, abi: positionManagerAbi, eventName: "Transfer", args: { to: w.account }, fromBlock: f, toBlock: t }), fromBlock);
      setTruncated(scan.truncated ? scan.scannedTo : undefined);
      const ids = [...new Set([...scan.events.map((l) => l.args.id!), ...extra].map(String))].map(BigInt);
      const ps = (await Promise.all(ids.map((id) => readPosition(net, id, poolKey)))).filter((p): p is Position => !!p);
      setList(ps);
    } catch (e) {
      setErr(explainError(e));
    }
  }, [w.account, net, fromBlock, poolKey, extra]);

  useEffect(() => {
    load();
  }, [load, refresh]);

  if (!w.account) return null;
  return (
    <div className="mt-6 border-t border-rule pt-4" data-testid="positions">
      <p className="text-sm font-medium text-ink">Your positions in this pool</p>
      {err && <Notice tone="fail">{err}</Notice>}
      {removed && (
        <div className="my-2" data-testid="lp-removed">
          <Notice tone="pass" title={`Liquidity removed from #${removed.tokenId}${removed.burned ? " and NFT burned" : ""}`}>
            Returned to your wallet (from the receipt&apos;s Transfer events): {tokens.map((t, i) => fmt(removed.deltas[i], t)).join(" + ")}. Tx{" "}
            <Hash value={removed.hash} href={explorerTx(net, removed.hash)} /> {net.isLocal && "(local fork transaction, not on mainnet)"}
          </Notice>
        </div>
      )}
      {!list ? (
        <p className="text-xs text-ink-3">Reading positions…</p>
      ) : list.length === 0 ? (
        <p className="text-xs text-ink-3">None found (PositionManager Transfer events to your wallet since this pool was created).</p>
      ) : (
        <ul className="mt-2 flex flex-col gap-3">
          {list.map((p) => (
            <PositionRow key={`${p.tokenId}-${p.liquidity}`} p={p} poolKey={poolKey} tokens={tokens} sqrtPriceX96={sqrtPriceX96} onRemoved={(r) => { setRemoved(r); onChanged(); }} />
          ))}
        </ul>
      )}
      {truncated !== undefined && (
        <p className="mt-2 text-xs text-ink-3" data-testid="positions-truncated">
          Searched up to block {truncated.toString()} (the public RPC serves 100-block ranges). Positions minted later: enter the id below.
        </p>
      )}
      <div className="mt-3 flex flex-wrap items-end gap-2">
        <Field label="Look up a position id" htmlFor="lp-lookup">
          <input id="lp-lookup" className={`${inputCls} max-w-40`} value={lookup} onChange={(e) => setLookup(e.target.value.trim())} />
        </Field>
        <Button variant="secondary" disabled={!/^\d+$/.test(lookup)} onClick={() => setExtra((x) => [...x, BigInt(lookup)])}>
          Add
        </Button>
      </div>
    </div>
  );
}

function PositionRow({ p, poolKey, tokens, sqrtPriceX96, onRemoved }: { p: Position; poolKey: PoolKey; tokens: TokenInfo[]; sqrtPriceX96: bigint; onRemoved: (r: { tokenId: bigint; hash: Hex; deltas: bigint[]; burned: boolean }) => void }) {
  const w = useWallet();
  const net = w.network;
  const [pct, setPct] = useState(100);
  const [slip, setSlip] = useState("1");
  const [burn, setBurn] = useState(true);
  const mine = !!w.account && p.owner.toLowerCase() === w.account.toLowerCase();
  const now = amountsForLiquidity(sqrtPriceX96, p.tickLower, p.tickUpper, p.liquidity, false);
  const bps = parseBps(slip) ?? 100;
  const liq = (p.liquidity * BigInt(pct)) / 100n;
  const exp = amountsForLiquidity(sqrtPriceX96, p.tickLower, p.tickUpper, liq, false);
  const min0 = withSlippageDown(exp.amount0, bps);
  const min1 = withSlippageDown(exp.amount1, bps);
  const doBurn = burn && pct === 100;

  return (
    <li className="rounded-lg border border-rule bg-sunken p-3 text-sm" data-testid={`position-${p.tokenId}`}>
      <div className="flex flex-wrap items-center gap-2">
        <span className="font-mono font-semibold text-ink">#{p.tokenId.toString()}</span>
        {mine ? <Badge tone="pass">owned by you</Badge> : <Badge>owner {p.owner.slice(0, 8)}…</Badge>}
        <span className="text-ink-3">
          liquidity {p.liquidity.toString()} · ticks {p.tickLower} … {p.tickUpper} · now ≈ {fmt(now.amount0, tokens[0])} + {fmt(now.amount1, tokens[1])}
        </span>
      </div>
      {mine &&
        p.liquidity > 0n && (
          <div className="mt-3">
            <div className="flex flex-wrap items-end gap-3">
              <Field label="Remove (%)" htmlFor={`rm-${p.tokenId}`}>
                <input id={`rm-${p.tokenId}`} type="number" min={1} max={100} className={`${inputCls} max-w-24`} value={pct} onChange={(e) => setPct(Math.min(100, Math.max(1, Number(e.target.value) || 1)))} data-testid="rm-pct" />
              </Field>
              <Field label="Slippage (%)" htmlFor={`rs-${p.tokenId}`}>
                <input id={`rs-${p.tokenId}`} className={`${inputCls} max-w-24`} value={slip} onChange={(e) => setSlip(e.target.value.trim())} />
              </Field>
              <label className="flex items-center gap-2 pb-2 text-xs text-ink-2">
                <input type="checkbox" checked={burn} disabled={pct !== 100} onChange={(e) => setBurn(e.target.checked)} /> Burn the NFT (at 100%)
              </label>
            </div>
            <ol className="mt-3" key={`${pct}|${bps}|${doBurn}`}>
              <TxStep
                n={1}
                title={`Remove ${pct}% (${doBurn ? "and burn" : "keep NFT"})`}
                testId="step-lp-remove"
                prepare={async () => {
                  const blk = await publicClient(net).getBlock();
                  return {
                    address: UNISWAP.positionManager,
                    abi: positionManagerAbi,
                    functionName: "modifyLiquidities",
                    args: [encodeRemove(poolKey, p.tokenId, liq, min0, min1, w.account!, doBurn), blk.timestamp + 600n],
                    summary: `Remove liquidity ${liq} from #${p.tokenId}: at least ${fmt(min0, tokens[0])} and ${fmt(min1, tokens[1])} back to your wallet${doBurn ? ", then burn the NFT" : ""}.`,
                  };
                }}
                onDone={({ receipt, hash }) => onRemoved({ tokenId: p.tokenId, hash, deltas: deltasFromReceipt(receipt, w.account!, tokens), burned: doBurn })}
              />
            </ol>
          </div>
        )}
    </li>
  );
}
