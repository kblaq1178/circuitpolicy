import { describe, expect, it } from "vitest";
import { readFileSync, writeFileSync } from "node:fs";
import { keccak256, toHex } from "viem";
import { launchGuard, sizeLe, sizeLeExactInDir } from "../src/lib/compiler";
import { simulate } from "../src/lib/netlist";
import { encodeInput, explain } from "../src/lib/policy";

/** Netlists written by forge from the Solidity compiler (test/TapeOutPhase5.t.sol: test_p5_09_compilerFixtures). */
const fixtures: Record<string, { nIn: number; gates: number; netlist: string; keccak: string }> = JSON.parse(
  readFileSync(new URL("./fixtures/solidity-netlists.json", import.meta.url), "utf8"),
);

const cases: [string, () => ReturnType<typeof sizeLe>][] = [
  ["sizeLe_1000", () => sizeLe(1000)],
  ["sizeLe_0", () => sizeLe(0)],
  ["sizeLe_65534", () => sizeLe(65534)],
  ["sizeLe_12345", () => sizeLe(12345)],
  ["dir_1000_true", () => sizeLeExactInDir(1000, true)],
  ["dir_777_false", () => sizeLeExactInDir(777, false)],
  ["lg_100_15_5000", () => launchGuard(100, 15, 5000)],
  ["lg_1_1_65534", () => launchGuard(1, 1, 65534)],
  ["lg_250_60_2500", () => launchGuard(250, 60, 2500)],
];

describe("TypeScript compiler == Solidity compiler (byte-identical)", () => {
  it("covers every fixture", () => {
    expect(Object.keys(fixtures).sort()).toEqual(cases.map((c) => c[0]).sort());
  });
  for (const [name, build] of cases) {
    it(name, () => {
      const c = build();
      const f = fixtures[name];
      expect(toHex(c.netlist)).toBe(f.netlist);
      expect(keccak256(c.netlist)).toBe(f.keccak);
      expect(c.nIn).toBe(f.nIn);
      expect(c.gates).toBe(f.gates);
    });
  }
  it("matches the Phase 4B published gate counts (42 / 46 / 141)", () => {
    expect(sizeLe(1000).gates).toBe(42);
    expect(sizeLeExactInDir(1000, true).gates).toBe(46);
    expect(launchGuard(100, 15, 5000).gates).toBe(141);
  });
});

describe("reverse direction: TS-generated vectors for the Solidity side", () => {
  it("writes ts-netlists.json (consumed by TapeOutPhase5 test_p5_10)", () => {
    const out: Record<string, { netlist: string; keccak: string }> = {};
    for (const [name, build] of cases) {
      const c = build();
      out[name] = { netlist: toHex(c.netlist), keccak: keccak256(c.netlist) };
    }
    writeFileSync(new URL("./fixtures/ts-netlists.json", import.meta.url), JSON.stringify(out, null, 1));
  });
});

describe("local NAND simulation == reference semantics", () => {
  it("size cap: exhaustive over all 65,536 sizes", () => {
    const c = sizeLe(1000);
    for (let x = 0; x <= 0xffff; x++) {
      const got = simulate(c.netlist, 16, 1, encodeInput(x, false, false, 0, 2)).outputs[0];
      if (got !== x <= 1000) throw new Error(`mismatch at ${x}`);
    }
  });

  it("directional cap: all flag combinations at boundaries", () => {
    for (const dir of [true, false]) {
      const c = sizeLeExactInDir(777, dir);
      for (const size of [0, 776, 777, 778, 65535])
        for (const zf of [true, false])
          for (const ex of [true, false]) {
            const got = simulate(c.netlist, 18, 1, encodeInput(size, zf, ex, 0, 3)).outputs[0];
            expect(got).toBe(explain({ template: "directionalCap", k: 777, zeroForOne: dir }, size, { zeroForOne: zf, exactInput: ex, minutesSinceCreation: 0 }).allow);
          }
    }
  });

  it("launch guard: randomized 20,000 cases + boundaries", () => {
    const p = { template: "launchGuard" as const, kEarly: 100, tMin: 15, kLate: 5000 };
    const c = launchGuard(p.kEarly, p.tMin, p.kLate);
    let seed = 7;
    const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed);
    const sizes = [0, 100, 101, 5000, 5001, 65535];
    const mins = [0, 14, 15, 16, 65535];
    const pairs: [number, number][] = [];
    for (const s of sizes) for (const m of mins) pairs.push([s, m]);
    for (let i = 0; i < 20000; i++) pairs.push([rnd() & 0xffff, rnd() % 64]);
    for (const [s, m] of pairs) {
      const got = simulate(c.netlist, 34, 1, encodeInput(s, true, true, m, 5)).outputs[0];
      const want = explain(p, s, { zeroForOne: true, exactInput: true, minutesSinceCreation: m }).allow;
      if (got !== want) throw new Error(`mismatch size=${s} mins=${m}`);
    }
  });
});

describe("compiler input validation", () => {
  it("rejects out-of-range parameters", () => {
    expect(() => sizeLe(-1)).toThrow();
    expect(() => sizeLe(65536)).toThrow();
    expect(() => sizeLe(1.5)).toThrow();
    expect(() => launchGuard(100, 0, 5000)).toThrow();
  });
});
