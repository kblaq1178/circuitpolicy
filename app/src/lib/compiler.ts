/**
 * TypeScript port of test/utils/PolicyCircuitCompiler.sol.
 *
 * It MUST emit byte-identical netlists to the Solidity version: same gate order, same constant folding,
 * same left-to-right argument evaluation in or_/and_. Equivalence is pinned by
 * test/compiler.test.ts against fixtures written by forge (test_p5_09_compilerFixtures).
 *
 * Netlist format (TapeOut, decoded from live X Layer circuits): 7 bytes per gate =
 *   [type:1 (0x00 = NAND)][inputA node:3][inputB node:3], big-endian.
 * Nodes 2 .. 2+nIn-1 are inputs; each gate creates the next node; outputs are the last nOut gates.
 *
 * This is deliberately NOT a general-purpose compiler: only the three verified templates are exposed.
 */

const F = -1; // symbolic constant false
const T = -2; // symbolic constant true

class Builder {
  readonly bytes: number[] = [];
  next: number;
  used = 0n;
  constructor(readonly nIn: number) {
    this.next = 2 + nIn;
  }

  nand(x: number, y: number): number {
    if (!(x < this.next && y < this.next && x >= 2 && y >= 2)) throw new Error("bad ref");
    if (x < 2 + this.nIn) this.used |= 1n << BigInt(x - 2);
    if (y < 2 + this.nIn) this.used |= 1n << BigInt(y - 2);
    this.bytes.push(0x00, (x >> 16) & 0xff, (x >> 8) & 0xff, x & 0xff, (y >> 16) & 0xff, (y >> 8) & 0xff, y & 0xff);
    return this.next++;
  }

  not(x: number): number {
    if (x === F) return T;
    if (x === T) return F;
    return this.nand(x, x);
  }

  and(x: number, y: number): number {
    if (x === F || y === F) return F;
    if (x === T) return y;
    if (y === T) return x;
    const n = this.nand(x, y);
    return this.nand(n, n);
  }

  or(x: number, y: number): number {
    if (x === T || y === T) return T;
    if (x === F) return y;
    if (y === F) return x;
    const nx = this.not(x); // left operand first, as in Solidity
    const ny = this.not(y);
    return this.nand(nx, ny);
  }

  /** value(bits firstBit..firstBit+width-1) > k, LSB to MSB */
  gtConst(firstBit: number, width: number, k: number): number {
    let gt = F;
    for (let i = 0; i < width; i++) {
      const x = inp(firstBit + i);
      gt = Math.floor(k / 2 ** i) % 2 === 0 ? this.or(x, gt) : this.and(x, gt);
    }
    return gt;
  }

  leConst(firstBit: number, width: number, k: number): number {
    return this.not(this.gtConst(firstBit, width, k));
  }

  finish(out: number): Uint8Array {
    if (out === T || out === F) {
      const inner = this.nand(inp(0), inp(0));
      const one = this.nand(inp(0), inner);
      out = out === T ? one : this.nand(one, one);
    }
    for (let i = 0; i < this.nIn; i++) {
      if (((this.used >> BigInt(i)) & 1n) === 0n) {
        const x = inp(i);
        const inner = this.nand(x, x);
        const one = this.nand(x, inner);
        out = this.and(out, one);
      }
    }
    const n1 = this.nand(out, out);
    this.nand(n1, n1);
    return Uint8Array.from(this.bytes);
  }
}

const inp = (bit: number) => 2 + bit;

export interface CompiledCircuit {
  netlist: Uint8Array;
  nIn: number;
  nOut: 1;
  gates: number;
}

function result(netlist: Uint8Array, nIn: number): CompiledCircuit {
  return { netlist, nIn, nOut: 1, gates: netlist.length / 7 };
}

function checkField(name: string, v: number) {
  if (!Number.isInteger(v) || v < 0 || v > 0xffff) throw new RangeError(`${name} must be an integer in [0, 65535]`);
}

/** size <= k */
export function sizeLe(k: number): CompiledCircuit {
  checkField("k", k);
  const b = new Builder(16);
  return result(b.finish(b.leConst(0, 16, k)), 16);
}

/** size <= k AND exactInput AND zeroForOne == dir */
export function sizeLeExactInDir(k: number, dir: boolean): CompiledCircuit {
  checkField("k", k);
  const b = new Builder(18);
  const s = b.leConst(0, 16, k);
  const d = dir ? inp(16) : b.not(inp(16));
  const sx = b.and(s, inp(17));
  return result(b.finish(b.and(sx, d)), 18);
}

/** size <= kEarly OR (minutes >= tMin AND size <= kLate) */
export function launchGuard(kEarly: number, tMin: number, kLate: number): CompiledCircuit {
  checkField("kEarly", kEarly);
  checkField("kLate", kLate);
  checkField("tMin", tMin);
  if (tMin < 1) throw new RangeError("tMin must be >= 1");
  const b = new Builder(34);
  const early = b.leConst(0, 16, kEarly);
  const gtT = b.gtConst(18, 16, tMin - 1); // Solidity evaluates and_'s arguments left to right
  const leLate = b.leConst(0, 16, kLate);
  const late = b.and(gtT, leLate);
  return result(b.finish(b.or(early, late)), 34);
}
