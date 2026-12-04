"use client";

import { useState } from "react";
import { createPublicClient, http, isAddress, type Address } from "viem";
import { erc20Abi } from "@/lib/abis";
import { MAX_CAP, TEMPLATES, type PolicyConfig, type PolicyParams, type TemplateId, type TokenSide, type ValidationIssue } from "@/lib/policy";
import { useWallet } from "@/lib/wallet";
import { Button, Field, cx, inputCls } from "./ui";

export function PolicyEditor({ cfg, onChange, issues }: { cfg: PolicyConfig; onChange: (c: PolicyConfig) => void; issues: ValidationIssue[] }) {
  const err = (f: string) => issues.find((i) => i.field === f)?.message;
  const p = cfg.params;
  const setParams = (np: PolicyParams) => onChange({ ...cfg, params: np });

  const pickTemplate = (t: TemplateId) => {
    if (t === p.template) return;
    if (t === "sizeCap") setParams({ template: "sizeCap", k: "k" in p ? p.k : p.kLate });
    if (t === "directionalCap") setParams({ template: "directionalCap", k: "k" in p ? p.k : p.kLate, zeroForOne: true });
    if (t === "launchGuard") setParams({ template: "launchGuard", kEarly: 100, tMin: 15, kLate: "k" in p ? p.k : 5000 });
  };

  const num = (id: string, label: string, value: number, set: (v: number) => void, hint: string, min = 0, max = MAX_CAP) => (
    <Field label={label} htmlFor={id} hint={hint} error={err(id)}>
      <input
        id={id}
        data-testid={`param-${id}`}
        type="number"
        inputMode="numeric"
        min={min}
        max={max}
        step={1}
        value={Number.isFinite(value) ? value : ""}
        aria-invalid={!!err(id)}
        aria-describedby={err(id) ? `${id}-err` : undefined}
        onChange={(e) => set(e.target.value === "" ? NaN : Number(e.target.value))}
        className={inputCls}
      />
    </Field>
  );

  return (
    <div className="flex flex-col gap-6">
      <fieldset>
        <legend className="mb-2 text-xs font-medium text-ink-2">Template</legend>
        <div className="grid grid-cols-1 gap-2" role="radiogroup">
          {(Object.keys(TEMPLATES) as TemplateId[]).map((t) => (
            <label
              key={t}
              className={cx(
                "flex cursor-pointer gap-3 rounded-md border px-3 py-2.5",
                p.template === t ? "border-ink bg-surface" : "border-rule bg-surface hover:border-rule-strong",
              )}
            >
              <input type="radio" name="template" value={t} checked={p.template === t} onChange={() => pickTemplate(t)} className="mt-1" data-testid={`tpl-${t}`} />
              <span>
                <span className="block text-sm font-semibold">{TEMPLATES[t].name}</span>
                <span className="block text-xs text-ink-3">{TEMPLATES[t].summary}</span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {p.template === "sizeCap" && num("k", "Cap (policy units)", p.k, (k) => setParams({ ...p, k }), `0 – ${MAX_CAP.toLocaleString()}`)}
        {p.template === "directionalCap" && (
          <>
            {num("k", "Cap (policy units)", p.k, (k) => setParams({ ...p, k }), `0 – ${MAX_CAP.toLocaleString()}`)}
            <Field label="Allowed direction" htmlFor="dir">
              <select id="dir" className={inputCls} value={p.zeroForOne ? "0to1" : "1to0"} onChange={(e) => setParams({ ...p, zeroForOne: e.target.value === "0to1" })}>
                <option value="0to1">
                  Sell {cfg.token0.symbol} for {cfg.token1.symbol}
                </option>
                <option value="1to0">
                  Sell {cfg.token1.symbol} for {cfg.token0.symbol}
                </option>
              </select>
            </Field>
          </>
        )}
        {p.template === "launchGuard" && (
          <>
            {num("kEarly", "Launch-window cap (units)", p.kEarly, (kEarly) => setParams({ ...p, kEarly }), "Max swap size while the window is open")}
            {num("tMin", "Window length (minutes)", p.tMin, (tMin) => setParams({ ...p, tMin }), "Counted from pool creation", 1)}
            {num("kLate", "Post-launch cap (units)", p.kLate, (kLate) => setParams({ ...p, kLate }), "Max swap size after the window")}
          </>
        )}
      </div>

      <TokenUnits cfg={cfg} onChange={onChange} err={err} />
    </div>
  );
}

function TokenUnits({ cfg, onChange, err }: { cfg: PolicyConfig; onChange: (c: PolicyConfig) => void; err: (f: string) => string | undefined }) {
  const { network, local } = useWallet();
  const side = (n: "token0" | "token1", s: TokenSide) => {
    const set = (patch: Partial<TokenSide>) => onChange({ ...cfg, [n]: { ...s, ...patch } });
    return (
      <div className="grid grid-cols-[1fr_80px_1fr] gap-2">
        <Field label={`${n} symbol`} htmlFor={`${n}-sym`}>
          <input id={`${n}-sym`} className={inputCls} value={s.symbol} maxLength={16} onChange={(e) => set({ symbol: e.target.value })} />
        </Field>
        <Field label="decimals" htmlFor={`${n}-dec`} error={err(`${n}.decimals`)}>
          <input id={`${n}-dec`} type="number" className={inputCls} value={s.decimals} min={0} max={36} aria-invalid={!!err(`${n}.decimals`)} onChange={(e) => set({ decimals: Number(e.target.value) })} />
        </Field>
        <Field label="1 policy unit =" htmlFor={`${n}-unit`} error={err(`${n}.unit`)}>
          <input id={`${n}-unit`} data-testid={`${n}-unit`} className={inputCls} value={s.unit} aria-invalid={!!err(`${n}.unit`)} onChange={(e) => set({ unit: e.target.value.trim() })} />
        </Field>
      </div>
    );
  };
  return (
    <fieldset className="rounded-md border border-rule p-4">
      <legend className="px-1 text-xs font-medium text-ink-2">Token units</legend>
      <p className="mb-3 text-xs leading-relaxed text-ink-3">
        Caps are counted in policy units of the swap&apos;s specified token: the input token for exact-input swaps, the output token
        for exact-output swaps. Amounts are rounded up to whole units. Pick units so the caps you need fit in 0–65,534.
      </p>
      <div className="flex flex-col gap-3">
        {side("token0", cfg.token0)}
        {side("token1", cfg.token1)}
      </div>
      <TokenLoader cfg={cfg} onChange={onChange} />
      {network.isLocal && local && (
        <Button
          variant="ghost"
          className="mt-2 px-0 text-xs"
          onClick={() =>
            onChange({
              ...cfg,
              token0: { symbol: "LAUNCH", decimals: 18, unit: "1" },
              token1: { symbol: "dUSD", decimals: 6, unit: "0.05" },
            })
          }
        >
          Use the local demo tokens (1 unit = 1 LAUNCH or 0.05 dUSD, about equal value at 0.05 dUSD per LAUNCH)
        </Button>
      )}
    </fieldset>
  );
}

/** Reads symbol/decimals from token contracts so decimals are never typed by hand when addresses are known. */
function TokenLoader({ cfg, onChange }: { cfg: PolicyConfig; onChange: (c: PolicyConfig) => void }) {
  const { network } = useWallet();
  const [a0, setA0] = useState("");
  const [a1, setA1] = useState("");
  const [msg, setMsg] = useState<string>();
  const [busy, setBusy] = useState(false);
  const load = async () => {
    if (!isAddress(a0) || !isAddress(a1)) return setMsg("Enter two token addresses.");
    setBusy(true);
    try {
      const c = createPublicClient({ chain: network.chain, transport: http(network.chain.rpcUrls.default.http[0]) });
      const [lo, hi] = a0.toLowerCase() < a1.toLowerCase() ? [a0, a1] : [a1, a0];
      const read = async (a: Address) =>
        Promise.all([c.readContract({ address: a, abi: erc20Abi, functionName: "symbol" }), c.readContract({ address: a, abi: erc20Abi, functionName: "decimals" })]);
      const [[s0, d0], [s1, d1]] = await Promise.all([read(lo as Address), read(hi as Address)]);
      onChange({ ...cfg, token0: { ...cfg.token0, symbol: s0, decimals: d0 }, token1: { ...cfg.token1, symbol: s1, decimals: d1 } });
      setMsg(`Loaded from ${network.label}. token0 is the lower address (Uniswap ordering).`);
    } catch {
      setMsg(`Could not read both tokens on ${network.label}.`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <details className="mt-3">
      <summary className="cursor-pointer text-xs text-ink-2">Load symbols and decimals from token addresses</summary>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <input aria-label="Token A address" placeholder="0x… token A" className={inputCls} value={a0} onChange={(e) => (setA0(e.target.value.trim()), setMsg(undefined))} />
        <input aria-label="Token B address" placeholder="0x… token B" className={inputCls} value={a1} onChange={(e) => (setA1(e.target.value.trim()), setMsg(undefined))} />
        <Button variant="secondary" onClick={load} disabled={busy}>
          {busy ? "Reading…" : "Read"}
        </Button>
      </div>
      {msg && <p className="mt-1 text-xs text-ink-3">{msg}</p>}
    </details>
  );
}
