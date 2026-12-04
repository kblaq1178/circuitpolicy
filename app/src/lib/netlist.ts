import { keccak256, toHex, type Hex } from "viem";

export interface Gate {
  index: number; // 0-based gate index
  node: number; // node id this gate creates
  type: number; // 0 = NAND
  a: number;
  b: number;
}

export function parseNetlist(netlist: Uint8Array, nIn: number): Gate[] {
  if (netlist.length % 7 !== 0) throw new Error(`netlist length ${netlist.length} is not a multiple of 7`);
  const gates: Gate[] = [];
  for (let i = 0; i < netlist.length / 7; i++) {
    const o = i * 7;
    const a = (netlist[o + 1] << 16) | (netlist[o + 2] << 8) | netlist[o + 3];
    const b = (netlist[o + 4] << 16) | (netlist[o + 5] << 8) | netlist[o + 6];
    gates.push({ index: i, node: 2 + nIn + i, type: netlist[o], a, b });
  }
  return gates;
}

/** Bits packed LSB-first, exactly as TapeOut's eval reads them. Missing bits read as 0. */
export function unpackBits(input: Uint8Array, nIn: number): boolean[] {
  const bits: boolean[] = [];
  for (let i = 0; i < nIn; i++) {
    const byte = input[i >> 3] ?? 0;
    bits.push(((byte >> (i & 7)) & 1) === 1);
  }
  return bits;
}

export interface SimulationResult {
  outputs: boolean[];
  /** value of every node (index = node id); nodes 0/1 are unused by our templates */
  values: boolean[];
}

/**
 * Local NAND evaluation of a netlist. This is a LOCAL simulation: it reproduces TapeOut's documented
 * semantics for NAND-only, stateless circuits; it is not a call to the on-chain processor.
 */
export function simulate(netlist: Uint8Array, nIn: number, nOut: number, input: Uint8Array): SimulationResult {
  const gates = parseNetlist(netlist, nIn);
  if (nOut < 1 || nOut > gates.length) throw new Error("bad nOut");
  const values: boolean[] = new Array(2 + nIn + gates.length).fill(false);
  unpackBits(input, nIn).forEach((v, i) => (values[2 + i] = v));
  for (const g of gates) {
    if (g.type !== 0) throw new Error(`gate ${g.index}: unsupported type ${g.type} (only NAND is simulated)`);
    if (g.a < 2 || g.b < 2 || g.a >= g.node || g.b >= g.node) throw new Error(`gate ${g.index}: invalid reference`);
    values[g.node] = !(values[g.a] && values[g.b]);
  }
  const outputs = gates.slice(gates.length - nOut).map((g) => values[g.node]);
  return { outputs, values };
}

/** Longest path from any input, per node (for the circuit diagram). */
export function depths(gates: Gate[], nIn: number): number[] {
  const d: number[] = new Array(2 + nIn + gates.length).fill(0);
  for (const g of gates) d[g.node] = Math.max(d[g.a], d[g.b]) + 1;
  return d;
}

export const netlistHash = (nl: Uint8Array): Hex => keccak256(nl);
export const netlistHex = (nl: Uint8Array): Hex => toHex(nl);

export function hexToBytes(h: string): Uint8Array {
  const s = h.startsWith("0x") ? h.slice(2) : h;
  if (s.length % 2 !== 0 || /[^0-9a-fA-F]/.test(s)) throw new Error("invalid hex");
  const out = new Uint8Array(s.length / 2);
  for (let i = 0; i < out.length; i++) out[i] = parseInt(s.slice(2 * i, 2 * i + 2), 16);
  return out;
}

export function bytesEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}

/** First differing gate index, or -1. */
export function firstDifferentGate(a: Uint8Array, b: Uint8Array): number {
  const n = Math.min(a.length, b.length);
  for (let i = 0; i < n; i++) if (a[i] !== b[i]) return Math.floor(i / 7);
  return a.length === b.length ? -1 : Math.floor(n / 7);
}
