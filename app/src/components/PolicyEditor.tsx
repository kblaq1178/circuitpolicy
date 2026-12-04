"use client";

import { useState } from "react";
import { createPublicClient, http, isAddress, type Address } from "viem";
import { erc20Abi } from "@/lib/abis";
import { capInTokens, MAX_CAP, TEMPLATES, type PolicyConfig, type PolicyParams, type TemplateId, type TokenSide, type ValidationIssue } from "@/lib/policy";
import { useWallet } from "@/lib/wallet";
import { Button, Field, cx, inputCls } from "./ui";

/** k policy units expressed in both tokens, or undefined while the token units are invalid. */
export function capBoth(k: number, cfg: PolicyConfig): string | undefined {
  if (!Number.isInteger(k) || k < 0) return undefined;
  try {
    return `${capInTokens(k, cfg.token0)} ${cfg.token0.symbol} or ${capInTokens(k, cfg.token1)} ${cfg.token1.symbol}`;
  } catch {
    return undefined;
  }
}

const GLYPH: Record<TemplateId, string> = {
  sizeCap: "M3 13h14M3 13V9h4v4M9 13V5h2v8",
  directionalCap: "M3 10h11M11 6l4 4-4 4",
  launchGuard: "M3 14V8h6v6M9 14V4h8v10M3 14h14",
};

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

  const num = (id: string, label: string, value: number, set: (v: number) => void, hint: string, opts: { min?: number; max?: number; tokens?: boolean } = {}) => {
    const tokens = opts.tokens !== false && !err(id) ? capBoth(value, cfg) : undefined;
    return (
      <Field label={label} htmlFor={id} hint={tokens ? <span className="num">= {tokens}</span> : hint} error={err(id)}>
        <input
          id={id}
          data-testid={`param-${id}`}
          type="number"
          inputMode="numeric"
          min={opts.min ?? 0}
          max={opts.max ?? MAX_CAP}
          step={1}
          value={Number.isFinite(value) ? value : ""}
          aria-invalid={!!err(id)}
          aria-describedby={err(id) ? `${id}-err` : undefined}
          onChange={(e) => set(e.target.value === "" ? NaN : Number(e.target.value))}
          className={inputCls}
        />
      </Field>
    );
  };

  return (
    <div className="flex flex-col gap-6">
      <fieldset>
        <legend className="mb-2 text-xs font-medium text-ink-2">Template</legend>
        <div className="grid grid-cols-1 gap-2" role="radiogroup">
          {(Object.keys(TEMPLATES) as TemplateId[]).map((t) => {
            const on = p.template === t;
            return (
              <label
                key={t}
                className={cx(
                  "flex cursor-pointer items-start gap-3 rounded-lg border px-3 py-3 transition-colors has-[:focus-visible]:outline has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-focus",
                  on ? "border-signal-line bg-signal-soft" : "border-rule bg-sunken hover:border-rule-strong",
                )}
              >
                <input type="radio" name="template" value={t} checked={on} onChange={() => pickTemplate(t)} className="mt-1 shrink-0" data-testid={`tpl-${t}`} />
                <svg width="20" height="20" viewBox="0 0 20 20" aria-hidden className={cx("mt-0.5 shrink-0", on ? "text-signal" : "text-ink-3")}>
                  <path d={GLYPH[t]} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                <span className="min-w-0">
                  <span className={cx("block text-sm font-semibold", on ? "text-ink" : "text-ink-2")}>{TEMPLATES[t].name}</span>
                  <span className="block text-xs leading-relaxed text-ink-3">{TEMPLATES[t].summary}</span>
                </span>
              </label>
            );
          })}
        </div>
      </fieldset>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        {p.template === "sizeCap" && num("k", "Cap (policy units)", p.k, (k) => setParams({ ...p, k }), `0 – ${MAX_CAP.toLocaleString()}`)}
        {p.template === "directionalCap" && (
          <>
            {num("k", "Cap (policy units)", p.k, (k) => setParams({ ...p, k }), `0 – ${MAX_CAP.toLocaleString()}`)}
            <Field label="Allowed direction" htmlFor="dir" hint="Exact-input swaps only">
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
            {num("tMin", "Window length (minutes)", p.tMin, (tMin) => setParams({ ...p, tMin }), "Counted from pool creation", { min: 1, tokens: false })}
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
  const placeholder = cfg.token0.symbol === "TOKEN0" || cfg.token1.symbol === "TOKEN1";
  const side = (n: "token0" | "token1", s: TokenSide) => {
    const set = (patch: Partial<TokenSide>) => onChange({ ...cfg, [n]: { ...s, ...patch } });
    return (
      <div className="grid grid-cols-[minmax(0,1fr)_72px_minmax(0,1fr)] gap-2">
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
    <fieldset className="rounded-lg border border-rule bg-sunken/50 p-4">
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
        <div className={cx("mt-3 flex flex-col gap-2", placeholder && "rounded-md border border-rule-strong bg-raised p-3")}>
          {placeholder && (
            <p className="text-xs leading-relaxed text-ink-2">
              TOKEN0 and TOKEN1 are placeholders. Publish &amp; Bind checks decimals against the real token contracts, so use the fork&apos;s demo
              tokens or load your own above.
            </p>
          )}
          <Button
            variant={placeholder ? "secondary" : "ghost"}
            className={cx("h-auto text-left text-xs", !placeholder && "px-0 text-ink-3 hover:bg-transparent hover:text-ink")}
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
        </div>
      )}
    </fieldset>
  );
}

interface Read {
  token0: { symbol: string; decimals: number; address: string };
  token1: { symbol: string; decimals: number; address: string };
}

/**
 * Reads symbol/decimals from token contracts and shows them next to the policy's current values.
 * Nothing changes until the user applies them; units are never rewritten.
 */
function TokenLoader({ cfg, onChange }: { cfg: PolicyConfig; onChange: (c: PolicyConfig) => void }) {
  const { network } = useWallet();
  const [a0, setA0] = useState("");
  const [a1, setA1] = useState("");
  const [msg, setMsg] = useState<string>();
  const [read, setRead] = useState<Read>();
  const [busy, setBusy] = useState(false);
  const load = async () => {
    setRead(undefined);
    if (!isAddress(a0) || !isAddress(a1)) return setMsg("Enter two token addresses.");
    setBusy(true);
    try {
      const c = createPublicClient({ chain: network.chain, transport: http(network.chain.rpcUrls.default.http[0]) });
      const [lo, hi] = a0.toLowerCase() < a1.toLowerCase() ? [a0, a1] : [a1, a0];
      const get = async (a: Address) =>
        Promise.all([c.readContract({ address: a, abi: erc20Abi, functionName: "symbol" }), c.readContract({ address: a, abi: erc20Abi, functionName: "decimals" })]);
      const [[s0, d0], [s1, d1]] = await Promise.all([get(lo as Address), get(hi as Address)]);
      setRead({ token0: { symbol: s0, decimals: d0, address: lo }, token1: { symbol: s1, decimals: d1, address: hi } });
      setMsg(`Read from ${network.label}. token0 is the lower address (Uniswap ordering).`);
    } catch {
      setMsg(`Could not read both tokens on ${network.label}.`);
    } finally {
      setBusy(false);
    }
  };
  const differs = read && (["token0", "token1"] as const).some((n) => read[n].symbol !== cfg[n].symbol || read[n].decimals !== cfg[n].decimals);
  const unitTooPrecise = (n: "token0" | "token1") => !!read && (cfg[n].unit.split(".")[1] ?? "").length > read[n].decimals;
  return (
    <details className="mt-3" open={!!read}>
      <summary className="cursor-pointer text-xs text-ink-2 hover:text-ink">Check symbols and decimals against token addresses</summary>
      <div className="mt-2 grid grid-cols-1 gap-2 sm:grid-cols-[1fr_1fr_auto]">
        <input aria-label="Token A address" placeholder="0x… token A" className={inputCls} value={a0} onChange={(e) => (setA0(e.target.value.trim()), setMsg(undefined), setRead(undefined))} />
        <input aria-label="Token B address" placeholder="0x… token B" className={inputCls} value={a1} onChange={(e) => (setA1(e.target.value.trim()), setMsg(undefined), setRead(undefined))} />
        <Button variant="secondary" onClick={load} disabled={busy}>
          {busy ? "Reading…" : "Read"}
        </Button>
      </div>
      {msg && <p className="mt-1.5 text-xs text-ink-3">{msg}</p>}
      {read && (
        <div className="mt-3 overflow-x-auto rounded-md border border-rule">
          <table className="w-full text-xs">
            <thead className="text-left text-ink-3">
              <tr className="border-b border-rule">
                <th className="px-3 py-2 font-medium"> </th>
                <th className="px-3 py-2 font-medium">Policy now</th>
                <th className="px-3 py-2 font-medium">On-chain</th>
              </tr>
            </thead>
            <tbody>
              {(["token0", "token1"] as const).map((n) => {
                const same = read[n].symbol === cfg[n].symbol && read[n].decimals === cfg[n].decimals;
                return (
                  <tr key={n} className="border-b border-rule last:border-0">
                    <th scope="row" className="px-3 py-2 text-left font-mono font-normal text-ink-3">{n}</th>
                    <td className="num px-3 py-2 text-ink-2">
                      {cfg[n].symbol} · {cfg[n].decimals} dec
                    </td>
                    <td className={cx("num px-3 py-2", same ? "text-pass" : "text-reject")}>
                      {read[n].symbol} · {read[n].decimals} dec {same ? "✓" : "≠"}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
          <div className="border-t border-rule px-3 py-2.5 text-xs">
            {differs ? (
              <>
                <p className="text-reject">
                  The policy&apos;s token metadata differs from the contracts. Decimals decide what one policy unit means, so Publish &amp; Bind will not
                  create the pool while they differ.
                </p>
                {(unitTooPrecise("token0") || unitTooPrecise("token1")) && (
                  <p className="mt-1 text-ink-3">After applying, a unit with more decimal places than its token will be flagged for you to correct; it is not changed for you.</p>
                )}
                <Button
                  variant="secondary"
                  className="mt-2"
                  onClick={() =>
                    onChange({
                      ...cfg,
                      token0: { ...cfg.token0, symbol: read.token0.symbol, decimals: read.token0.decimals },
                      token1: { ...cfg.token1, symbol: read.token1.symbol, decimals: read.token1.decimals },
                    })
                  }
                >
                  Apply on-chain symbols and decimals
                </Button>
                <p className="mt-1.5 text-ink-3">Units and caps stay as you set them.</p>
              </>
            ) : (
              <p className="text-pass">The policy&apos;s symbols and decimals match both contracts.</p>
            )}
          </div>
        </div>
      )}
    </details>
  );
}
