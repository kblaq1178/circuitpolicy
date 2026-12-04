import { describe, expect, it } from "vitest";
import { launchGuard, sizeLe, sizeLeExactInDir } from "../src/lib/compiler";
import { bytesEqual, firstDifferentGate, hexToBytes, parseNetlist, unpackBits } from "../src/lib/netlist";
import { DEFAULT_CONFIG, deriveInput, describe as describePolicy, encodeInput, fromQuery, sizeUnits, toQuery, unitRaw, validate, type PolicyConfig } from "../src/lib/policy";
import { recognize } from "../src/lib/recognize";

const demo: PolicyConfig = {
  params: { template: "launchGuard", kEarly: 100, tMin: 15, kLate: 5000 },
  token0: { symbol: "LAUNCH", decimals: 18, unit: "1" },
  token1: { symbol: "dUSD", decimals: 6, unit: "0.05" },
};

describe("policy configuration validation", () => {
  it("accepts the demo policy", () => expect(validate(demo)).toEqual([]));
  it("rejects caps above 65,534 (65,535 is the saturation value)", () => {
    expect(validate({ ...demo, params: { template: "sizeCap", k: 65535 } })[0].field).toBe("k");
    expect(validate({ ...demo, params: { template: "sizeCap", k: 65534 } })).toEqual([]);
  });
  it("rejects non-integers, negative caps and tMin = 0", () => {
    expect(validate({ ...demo, params: { template: "sizeCap", k: 1.5 } }).length).toBe(1);
    expect(validate({ ...demo, params: { template: "sizeCap", k: -1 } }).length).toBe(1);
    expect(validate({ ...demo, params: { ...demo.params, tMin: 0 } as PolicyConfig["params"] })[0].field).toBe("tMin");
  });
  it("rejects kLate < kEarly", () => {
    expect(validate({ ...demo, params: { template: "launchGuard", kEarly: 500, tMin: 15, kLate: 100 } })[0].field).toBe("kLate");
  });
  it("rejects units finer than the token's decimals, zero and junk", () => {
    expect(validate({ ...demo, token1: { ...demo.token1, unit: "0.0000001" } })[0].field).toBe("token1.unit");
    expect(validate({ ...demo, token0: { ...demo.token0, unit: "0" } })[0].field).toBe("token0.unit");
    expect(validate({ ...demo, token0: { ...demo.token0, unit: "1e3" } })[0].field).toBe("token0.unit");
  });
  it("round-trips through the URL", () => {
    expect(fromQuery(new URLSearchParams(toQuery(demo)))).toEqual(demo);
    expect(fromQuery(new URLSearchParams("t=bogus"))).toEqual(DEFAULT_CONFIG);
  });
  it("describes the policy in token units, both tokens", () => {
    const d = describePolicy(demo).join(" ");
    expect(d).toContain("100 LAUNCH / 5 dUSD");
    expect(d).toContain("5000 LAUNCH / 250 dUSD");
  });
});

describe("circuit input encoding (port of PolicyInput.sol)", () => {
  it("packs LSB-first and saturates", () => {
    const b = encodeInput(0x1234, true, false, 3, 5);
    expect(Array.from(b)).toEqual([0x34, 0x12, 0x01 | (3 << 2), 0, 0]);
    const s = encodeInput(1e9, false, true, 1e9, 5);
    const bits = unpackBits(s, 34);
    expect(bits.slice(0, 16).every(Boolean)).toBe(true);
    expect(bits[16]).toBe(false);
    expect(bits[17]).toBe(true);
    expect(bits.slice(18, 34).every(Boolean)).toBe(true);
  });
  it("sizeUnits rounds up and saturates", () => {
    expect(sizeUnits(10n ** 18n, 10n ** 18n)).toBe(1);
    expect(sizeUnits(10n ** 18n + 1n, 10n ** 18n)).toBe(2);
    expect(sizeUnits(0n, 7n)).toBe(0);
    expect(sizeUnits(10n ** 40n, 1n)).toBe(0xffff);
  });
  it("measures the specified token: exact-output selling token0 is measured in token1 units", () => {
    // zeroForOne, exact output 5 dUSD -> specified = token1 -> 5 / 0.05 = 100 units
    const r = deriveInput(demo, { zeroForOne: true, exactInput: false, amountRaw: 5_000_000n, minutesSinceCreation: 0 }, 34);
    expect(r.specifiedIs0).toBe(false);
    expect(r.size).toBe(100);
    expect(unitRaw(demo.token1)).toBe(50_000n);
  });
});

describe("circuit verification helpers", () => {
  it("parses gates and finds the first differing gate", () => {
    const a = launchGuard(100, 15, 5000).netlist;
    const b = launchGuard(100, 16, 5000).netlist;
    expect(parseNetlist(a, 34).length).toBe(141);
    expect(bytesEqual(a, a)).toBe(true);
    expect(firstDifferentGate(a, b)).toBeGreaterThanOrEqual(0);
    expect(() => hexToBytes("0xzz")).toThrow();
  });
  it("recovers template parameters from a netlist alone, proven by recompilation", () => {
    expect(recognize(sizeLe(1234).netlist, 16, 1)).toEqual({ template: "sizeCap", k: 1234 });
    expect(recognize(sizeLeExactInDir(777, false).netlist, 18, 1)).toEqual({ template: "directionalCap", k: 777, zeroForOne: false });
    expect(recognize(launchGuard(100, 15, 5000).netlist, 34, 1)).toEqual({ template: "launchGuard", kEarly: 100, tMin: 15, kLate: 5000 });
    expect(recognize(launchGuard(250, 60, 2500).netlist, 34, 1)).toEqual({ template: "launchGuard", kEarly: 250, tMin: 60, kLate: 2500 });
  });
  it("refuses to recognise a tampered netlist", () => {
    const nl = sizeLe(1000).netlist.slice();
    nl[nl.length - 15] ^= 1; // corrupt a reference near the end
    expect(recognize(nl, 16, 1)).toBeUndefined();
    expect(recognize(sizeLe(1000).netlist, 16, 2)).toBeUndefined();
  });
});
