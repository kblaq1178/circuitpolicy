/**
 * Policy templates, validation, human-readable descriptions, reference semantics and the
 * PolicyInput encoding (port of src/PolicyInput.sol). One source of truth for the whole app.
 */
import { formatUnits, parseUnits } from "viem";
import { launchGuard, sizeLe, sizeLeExactInDir, type CompiledCircuit } from "./compiler";

export const MAX_FIELD = 0xffff;
/** Caps must stay <= 65,534: 65,535 is the saturation value, so a cap of 65,535 could never reject. */
export const MAX_CAP = 0xfffe;

export type TemplateId = "sizeCap" | "directionalCap" | "launchGuard";

export type PolicyParams =
  | { template: "sizeCap"; k: number }
  | { template: "directionalCap"; k: number; zeroForOne: boolean }
  | { template: "launchGuard"; kEarly: number; tMin: number; kLate: number };

export interface TokenSide {
  symbol: string;
  decimals: number;
  /** policy unit, in whole tokens, as a decimal string, e.g. "0.001" */
  unit: string;
}

export interface PolicyConfig {
  params: PolicyParams;
  token0: TokenSide;
  token1: TokenSide;
}

export const TEMPLATES: Record<TemplateId, { name: string; summary: string; nIn: number; inputs: string[] }> = {
  sizeCap: {
    name: "Size Cap",
    summary: "Every swap's specified amount must stay at or below a fixed cap.",
    nIn: 16,
    inputs: ["size (bits 0–15)"],
  },
  directionalCap: {
    name: "Directional Cap",
    summary: "Only exact-input swaps in one direction, each at or below a fixed cap.",
    nIn: 18,
    inputs: ["size (bits 0–15)", "zeroForOne (bit 16)", "exactInput (bit 17)"],
  },
  launchGuard: {
    name: "Launch Guard",
    summary: "Small swaps only during the launch window, then a larger cap. Fixed at pool creation.",
    nIn: 34,
    inputs: ["size (bits 0–15)", "zeroForOne (bit 16)", "exactInput (bit 17)", "minutes since creation (bits 18–33)"],
  },
};

export interface ValidationIssue {
  field: string;
  message: string;
}

function intIn(field: string, v: number, lo: number, hi: number, out: ValidationIssue[]) {
  if (!Number.isFinite(v) || !Number.isInteger(v)) out.push({ field, message: "Must be a whole number." });
  else if (v < lo || v > hi) out.push({ field, message: `Must be between ${lo.toLocaleString()} and ${hi.toLocaleString()}.` });
}

/** Unit in the token's smallest denomination. Throws if not representable. */
export function unitRaw(side: TokenSide): bigint {
  const raw = parseUnits(side.unit, side.decimals);
  if (raw <= 0n) throw new Error("unit must be positive");
  return raw;
}

export function validate(cfg: PolicyConfig): ValidationIssue[] {
  const out: ValidationIssue[] = [];
  const p = cfg.params;
  if (p.template === "sizeCap" || p.template === "directionalCap") intIn("k", p.k, 0, MAX_CAP, out);
  if (p.template === "launchGuard") {
    intIn("kEarly", p.kEarly, 0, MAX_CAP, out);
    intIn("kLate", p.kLate, 0, MAX_CAP, out);
    intIn("tMin", p.tMin, 1, MAX_CAP, out);
    if (out.length === 0 && p.kLate < p.kEarly)
      out.push({ field: "kLate", message: "The post-launch cap should not be smaller than the launch-window cap." });
  }
  for (const [name, side] of [["token0", cfg.token0], ["token1", cfg.token1]] as const) {
    intIn(`${name}.decimals`, side.decimals, 0, 36, out);
    if (!/^\d+(\.\d+)?$/.test(side.unit.trim())) {
      out.push({ field: `${name}.unit`, message: "Enter a positive decimal amount, e.g. 0.001." });
      continue;
    }
    const frac = side.unit.split(".")[1] ?? "";
    if (frac.length > side.decimals) {
      out.push({ field: `${name}.unit`, message: `More precision than the token's ${side.decimals} decimals.` });
      continue;
    }
    try {
      unitRaw(side);
    } catch {
      out.push({ field: `${name}.unit`, message: "Unit must be greater than zero." });
    }
  }
  return out;
}

export function compile(params: PolicyParams): CompiledCircuit {
  switch (params.template) {
    case "sizeCap":
      return sizeLe(params.k);
    case "directionalCap":
      return sizeLeExactInDir(params.k, params.zeroForOne);
    case "launchGuard":
      return launchGuard(params.kEarly, params.tMin, params.kLate);
  }
}

/** Cap expressed in whole tokens of one side: k * unit. */
export function capInTokens(k: number, side: TokenSide): string {
  return formatUnits(BigInt(k) * unitRaw(side), side.decimals);
}

export function describe(cfg: PolicyConfig): string[] {
  const p = cfg.params;
  const both = (k: number) => `${capInTokens(k, cfg.token0)} ${cfg.token0.symbol} / ${capInTokens(k, cfg.token1)} ${cfg.token1.symbol}`;
  const measure =
    "Size is the swap's specified amount (input for exact-input swaps, output for exact-output swaps), " +
    "converted to policy units of that token and rounded up.";
  switch (p.template) {
    case "sizeCap":
      return [`Every swap of at most ${p.k.toLocaleString()} units (${both(p.k)}) is allowed; larger swaps are rejected.`, measure];
    case "directionalCap": {
      const dir = p.zeroForOne ? `${cfg.token0.symbol} → ${cfg.token1.symbol}` : `${cfg.token1.symbol} → ${cfg.token0.symbol}`;
      const inTok = p.zeroForOne ? cfg.token0 : cfg.token1;
      return [
        `Only exact-input swaps selling ${inTok.symbol} (${dir}) are allowed, each of at most ${p.k.toLocaleString()} units (${capInTokens(p.k, inTok)} ${inTok.symbol}).`,
        "Swaps in the other direction and all exact-output swaps are rejected.",
      ];
    }
    case "launchGuard":
      return [
        `For the first ${p.tMin.toLocaleString()} minute${p.tMin === 1 ? "" : "s"} after pool creation, swaps of at most ${p.kEarly.toLocaleString()} units (${both(p.kEarly)}) are allowed.`,
        `From minute ${p.tMin.toLocaleString()} onward, swaps of at most ${p.kLate.toLocaleString()} units (${both(p.kLate)}) are allowed.`,
        measure,
      ];
  }
}

// ----------------------------------------------------------------- PolicyInput (port of src/PolicyInput.sol)

/** ceil(amount / unit), saturated to 16 bits */
export function sizeUnits(amount: bigint, unit: bigint): number {
  if (unit <= 0n) throw new Error("unit must be positive");
  if (amount < 0n) throw new Error("amount must be non-negative");
  let s = amount / unit;
  if (amount % unit !== 0n) s += 1n;
  return s > BigInt(MAX_FIELD) ? MAX_FIELD : Number(s);
}

export function encodeInput(size: number, zeroForOne: boolean, exactInput: boolean, minutes: number, nBytes: number): Uint8Array {
  const s = BigInt(Math.min(Math.max(0, Math.floor(size)), MAX_FIELD));
  const m = BigInt(Math.min(Math.max(0, Math.floor(minutes)), MAX_FIELD));
  const v = s | (zeroForOne ? 1n << 16n : 0n) | (exactInput ? 1n << 17n : 0n) | (m << 18n);
  const out = new Uint8Array(nBytes);
  for (let i = 0; i < nBytes; i++) out[i] = Number((v >> BigInt(8 * i)) & 0xffn);
  return out;
}

export interface SwapConditions {
  zeroForOne: boolean;
  exactInput: boolean;
  /** |amountSpecified| in the specified token's smallest denomination */
  amountRaw: bigint;
  minutesSinceCreation: number;
}

/** The same derivation the hook performs in beforeSwap. */
export function deriveInput(cfg: PolicyConfig, c: SwapConditions, nIn: number) {
  const specifiedIs0 = c.exactInput === c.zeroForOne;
  const side = specifiedIs0 ? cfg.token0 : cfg.token1;
  const size = sizeUnits(c.amountRaw, unitRaw(side));
  const bytes = encodeInput(size, c.zeroForOne, c.exactInput, c.minutesSinceCreation, Math.ceil(nIn / 8));
  return { size, specifiedIs0, specifiedSymbol: side.symbol, bytes };
}

export interface Explanation {
  allow: boolean;
  checks: { label: string; pass: boolean }[];
}

/** Reference semantics with a per-condition explanation (mirrors PolicyCircuitCompiler.ref*). */
export function explain(params: PolicyParams, size: number, c: Pick<SwapConditions, "zeroForOne" | "exactInput" | "minutesSinceCreation">): Explanation {
  const mins = Math.min(c.minutesSinceCreation, MAX_FIELD);
  switch (params.template) {
    case "sizeCap": {
      const ok = size <= params.k;
      return { allow: ok, checks: [{ label: `size ${size.toLocaleString()} ≤ cap ${params.k.toLocaleString()}`, pass: ok }] };
    }
    case "directionalCap": {
      const checks = [
        { label: `size ${size.toLocaleString()} ≤ cap ${params.k.toLocaleString()}`, pass: size <= params.k },
        { label: "swap is exact-input", pass: c.exactInput },
        { label: `direction is ${params.zeroForOne ? "token0 → token1" : "token1 → token0"}`, pass: c.zeroForOne === params.zeroForOne },
      ];
      return { allow: checks.every((x) => x.pass), checks };
    }
    case "launchGuard": {
      const early = size <= params.kEarly;
      const opened = mins >= params.tMin;
      const late = size <= params.kLate;
      return {
        allow: early || (opened && late),
        checks: [
          { label: `size ${size.toLocaleString()} ≤ launch-window cap ${params.kEarly.toLocaleString()}`, pass: early },
          { label: `${mins.toLocaleString()} min since creation ≥ ${params.tMin.toLocaleString()}`, pass: opened },
          { label: `size ${size.toLocaleString()} ≤ post-launch cap ${params.kLate.toLocaleString()}`, pass: late },
        ],
      };
    }
  }
}

// ----------------------------------------------------------------- URL (de)serialisation

export function toQuery(cfg: PolicyConfig): string {
  const q = new URLSearchParams();
  const p = cfg.params;
  q.set("t", p.template);
  if (p.template === "launchGuard") {
    q.set("kEarly", String(p.kEarly));
    q.set("tMin", String(p.tMin));
    q.set("kLate", String(p.kLate));
  } else {
    q.set("k", String(p.k));
    if (p.template === "directionalCap") q.set("dir", p.zeroForOne ? "0to1" : "1to0");
  }
  q.set("s0", cfg.token0.symbol);
  q.set("d0", String(cfg.token0.decimals));
  q.set("u0", cfg.token0.unit);
  q.set("s1", cfg.token1.symbol);
  q.set("d1", String(cfg.token1.decimals));
  q.set("u1", cfg.token1.unit);
  return q.toString();
}

export const DEFAULT_CONFIG: PolicyConfig = {
  params: { template: "launchGuard", kEarly: 100, tMin: 15, kLate: 5000 },
  token0: { symbol: "TOKEN0", decimals: 18, unit: "0.001" },
  token1: { symbol: "TOKEN1", decimals: 18, unit: "0.001" },
};

export function fromQuery(q: URLSearchParams): PolicyConfig {
  const num = (k: string, d: number) => {
    const v = q.get(k);
    return v === null || v.trim() === "" ? d : Number(v);
  };
  const t = q.get("t") as TemplateId | null;
  let params: PolicyParams;
  if (t === "sizeCap") params = { template: "sizeCap", k: num("k", 1000) };
  else if (t === "directionalCap") params = { template: "directionalCap", k: num("k", 1000), zeroForOne: q.get("dir") !== "1to0" };
  else if (t === "launchGuard") params = { template: "launchGuard", kEarly: num("kEarly", 100), tMin: num("tMin", 15), kLate: num("kLate", 5000) };
  else return DEFAULT_CONFIG;
  return {
    params,
    token0: { symbol: q.get("s0") || "TOKEN0", decimals: num("d0", 18), unit: q.get("u0") || "0.001" },
    token1: { symbol: q.get("s1") || "TOKEN1", decimals: num("d1", 18), unit: q.get("u1") || "0.001" },
  };
}
