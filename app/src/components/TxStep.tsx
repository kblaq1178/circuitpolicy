"use client";

import { useState, type ReactNode } from "react";
import { formatEther, type Abi, type Address, type Hex, type TransactionReceipt } from "viem";
import { explorerTx } from "@/lib/chains";
import { explainError, publicClient } from "@/lib/onchain";
import { useWallet } from "@/lib/wallet";
import { Badge, Button, Hash, cx } from "./ui";

export interface PreparedTx {
  address: Address;
  abi: Abi;
  functionName: string;
  args: readonly unknown[];
  value?: bigint;
  /** human-readable summary of what will happen */
  summary: string;
  /** extra resource requirements (token spend etc.), shown before signing */
  costs?: string[];
}

export type TxPhase = "idle" | "review" | "simulating" | "signing" | "pending" | "done" | "failed";

/**
 * One transaction, with an explicit review before anything is signed: target, function, arguments, value,
 * token spend, gas and fee. Nothing is ever sent automatically.
 */
export function TxStep({
  n,
  title,
  status,
  disabled,
  disabledReason,
  prepare,
  onDone,
  doneContent,
  children,
  testId,
  permanent,
}: {
  n: number;
  title: string;
  status?: "done" | "skipped";
  disabled?: boolean;
  disabledReason?: string;
  prepare: () => Promise<PreparedTx>;
  onDone: (r: { receipt: TransactionReceipt; result: unknown; hash: Hex }) => void | Promise<void>;
  doneContent?: ReactNode;
  children?: ReactNode;
  testId?: string;
  /** an irreversible action: the review panel says so and the send button names it */
  permanent?: boolean;
}) {
  const w = useWallet();
  const [phase, setPhase] = useState<TxPhase>("idle");
  const [tx, setTx] = useState<PreparedTx>();
  const [est, setEst] = useState<{ gas?: bigint; fee?: bigint; result?: unknown; error?: string }>({});
  const [hash, setHash] = useState<Hex>();
  const [err, setErr] = useState<string>();

  const review = async () => {
    setErr(undefined);
    setHash(undefined);
    setPhase("simulating");
    try {
      const p = await prepare();
      setTx(p);
      const c = publicClient(w.network);
      try {
        const sim = await c.simulateContract({ address: p.address, abi: p.abi, functionName: p.functionName, args: p.args, value: p.value, account: w.account });
        const [gas, gasPrice] = await Promise.all([
          c.estimateContractGas({ address: p.address, abi: p.abi, functionName: p.functionName, args: p.args, value: p.value, account: w.account! }),
          c.getGasPrice(),
        ]);
        setEst({ gas, fee: gas * gasPrice, result: sim.result });
      } catch (e) {
        setEst({ error: explainError(e) });
      }
      setPhase("review");
    } catch (e) {
      setErr(explainError(e));
      setPhase("failed");
    }
  };

  const send = async () => {
    if (!tx || !w.walletClient || !w.account) return;
    setPhase("signing");
    setErr(undefined);
    try {
      // Re-simulate right before signing: state (price, time, allowances) may have changed since the review.
      // A call that would now revert throws here, decoded, and is never broadcast.
      await publicClient(w.network).simulateContract({ address: tx.address, abi: tx.abi, functionName: tx.functionName, args: tx.args, value: tx.value, account: w.account } as never);
      const h = await w.walletClient.writeContract({
        address: tx.address,
        abi: tx.abi,
        functionName: tx.functionName,
        args: tx.args,
        value: tx.value,
        account: w.account,
        chain: w.network.chain,
      } as never);
      setHash(h);
      setPhase("pending");
      const receipt = await publicClient(w.network).waitForTransactionReceipt({ hash: h, timeout: 120_000 });
      if (receipt.status !== "success") throw new Error("Transaction reverted on-chain.");
      await onDone({ receipt, result: est.result, hash: h });
      setPhase("done");
    } catch (e) {
      const m = explainError(e);
      setErr(/rejected|denied/i.test(m) ? "You rejected the request in your wallet. Nothing was sent." : m);
      setPhase("failed");
    }
  };

  const isDone = status === "done" || phase === "done";
  const skipped = status === "skipped";
  const canWrite = w.ready && w.network.writesEnabled;

  return (
    <li className={cx("min-w-0 rounded-xl border bg-surface", isDone ? "border-pass-line" : "border-rule")} data-testid={testId} data-phase={isDone ? "done" : phase}>
      <div className="flex flex-wrap items-center gap-3 px-5 py-3.5">
        <span className={cx("flex h-6 w-6 shrink-0 items-center justify-center rounded-full font-mono text-xs font-semibold", isDone ? "bg-pass text-paper" : skipped ? "border border-rule-strong text-ink-3" : "border border-ink-3 text-ink")}>
          {isDone ? "✓" : n}
        </span>
        <span className="min-w-0 font-semibold text-ink">{title}</span>
        <span className="ml-auto">
          {isDone ? <Badge tone="pass">confirmed</Badge> : skipped ? <Badge>not needed</Badge> : phase === "pending" ? <Badge tone="info">pending</Badge> : phase === "failed" ? <Badge tone="fail">failed</Badge> : null}
        </span>
      </div>
      <div className="border-t border-rule px-5 py-4 text-sm">
        {children}
        {isDone && doneContent}
        {!isDone && !skipped && (
          <>
            {disabled && disabledReason && <p className="mb-2 text-ink-3">{disabledReason}</p>}
            {(phase === "idle" || phase === "failed" || phase === "simulating") && (
              <Button variant="secondary" onClick={review} disabled={disabled || !canWrite || phase === "simulating"} data-testid={testId && `${testId}-review`}>
                {phase === "simulating" ? "Preparing…" : "Review transaction"}
              </Button>
            )}
            {!canWrite && !disabled && <p className="mt-2 text-xs text-ink-3">{!w.account ? "Connect a wallet to continue." : !w.network.writesEnabled ? "Transactions are disabled on mainnet in this build." : `Switch your wallet to ${w.network.label}.`}</p>}
            {tx && (phase === "review" || phase === "signing" || phase === "pending") && (
              <div className="mt-1 rounded-lg border border-rule-strong bg-sunken p-4" data-testid={testId && `${testId}-panel`}>
                <p className="mb-3 font-medium text-ink">{tx.summary}</p>
                {permanent && (
                  <p className="mb-3 rounded-md border border-rule-strong bg-raised px-3 py-2 text-[13px] text-ink-2">
                    <strong className="font-semibold text-ink">Irreversible.</strong> Check the arguments below: once confirmed, this binding can never be changed or removed.
                  </p>
                )}
                <dl className="grid grid-cols-[88px_minmax(0,1fr)] gap-x-4 sm:grid-cols-[110px_minmax(0,1fr)] gap-y-1.5 text-[13px]">
                  <dt className="text-ink-3">Network</dt>
                  <dd>
                    {w.network.label} {w.network.isLocal && <Badge tone="local">local</Badge>}
                  </dd>
                  <dt className="text-ink-3">Contract</dt>
                  <dd>
                    <Hash value={tx.address} />
                  </dd>
                  <dt className="text-ink-3">Function</dt>
                  <dd className="font-mono">{tx.functionName}</dd>
                  <dt className="text-ink-3">Arguments</dt>
                  <dd className="hex-wrap font-mono text-[12px] text-ink-2">{formatArgs(tx.args)}</dd>
                  <dt className="text-ink-3">Value</dt>
                  <dd className="num">{formatEther(tx.value ?? 0n)} OKB</dd>
                  {tx.costs?.map((c) => (
                    <div key={c} className="contents">
                      <dt className="text-ink-3">Spends</dt>
                      <dd>{c}</dd>
                    </div>
                  ))}
                  <dt className="text-ink-3">Gas</dt>
                  <dd className="num">{est.gas ? `${est.gas.toLocaleString()} gas ≈ ${formatEther(est.fee ?? 0n)} OKB` : "—"}</dd>
                </dl>
                {est.error && (
                  <p className="mt-3 rounded-md border border-reject-line bg-reject-soft p-2 text-reject" role="alert" data-testid={testId && `${testId}-simerror`}>
                    Simulation says this would fail: {est.error}
                  </p>
                )}
                <div className="mt-4 flex flex-wrap gap-2">
                  <Button onClick={send} disabled={phase !== "review" || !!est.error} data-testid={testId && `${testId}-send`}>
                    {phase === "signing" ? "Waiting for signature…" : phase === "pending" ? "Waiting for confirmation…" : permanent ? "Sign & bind permanently" : "Sign & send"}
                  </Button>
                  {phase === "review" && (
                    <Button variant="ghost" onClick={() => setPhase("idle")}>
                      Cancel
                    </Button>
                  )}
                </div>
              </div>
            )}
          </>
        )}
        {hash && (
          <p className="mt-3 text-xs text-ink-3">
            Transaction <Hash value={hash} href={explorerTx(w.network, hash)} /> {w.network.isLocal && "(local fork transaction, not on mainnet)"}
          </p>
        )}
        {err && (
          <p className="mt-3 rounded-md border border-reject-line bg-reject-soft p-2 text-reject" role="alert" data-testid={testId && `${testId}-error`}>
            {err}
          </p>
        )}
      </div>
    </li>
  );
}

function formatArgs(args: readonly unknown[]): string {
  return args
    .map((a) => {
      if (typeof a === "bigint") return a.toString();
      if (typeof a === "string" && a.length > 74) return `${a.slice(0, 34)}…(${(a.length - 2) / 2} bytes)`;
      if (typeof a === "object" && a !== null) return JSON.stringify(a, (_, v) => (typeof v === "bigint" ? v.toString() : v));
      return String(a);
    })
    .join(", ");
}
