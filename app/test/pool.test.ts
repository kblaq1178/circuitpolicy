import { describe, expect, it } from "vitest";
import { fullRangeTicks, isqrt, MAX_SQRT_PRICE, MIN_SQRT_PRICE, priceToSqrtX96 } from "../src/lib/pool";

describe("isqrt", () => {
  it("is exact floor(sqrt) for small and huge values (and fast)", () => {
    for (let i = 0n; i < 2000n; i++) {
      const r = isqrt(i);
      expect(r * r <= i && (r + 1n) * (r + 1n) > i).toBe(true);
    }
    const t0 = Date.now();
    for (const n of [10n ** 56n * 3n, (1n << 255n) - 1n, 2n ** 192n * 5n * 10n ** 17n, 123456789123456789123456789n ** 2n + 7n]) {
      const r = isqrt(n);
      expect(r * r <= n && (r + 1n) * (r + 1n) > n).toBe(true);
    }
    expect(Date.now() - t0).toBeLessThan(200); // regression: a float-seeded version hung on these
  });
});

describe("priceToSqrtX96", () => {
  it("price 1 with equal decimals is 2^96", () => {
    expect(priceToSqrtX96("1", 18, 18)).toBe(1n << 96n);
  });
  it("accounts for decimals (0.05 dUSD[6] per LAUNCH[18])", () => {
    const s = priceToSqrtX96("0.05", 18, 6);
    // raw price = 0.05 * 1e6 / 1e18 = 5e-14
    const raw = Number(s) ** 2 / 2 ** 192;
    expect(raw / 5e-14).toBeCloseTo(1, 9);
  });
  it("rejects zero, garbage and out-of-range prices", () => {
    expect(() => priceToSqrtX96("0", 18, 18)).toThrow();
    expect(() => priceToSqrtX96("abc", 18, 18)).toThrow();
    expect(() => priceToSqrtX96("1", 0, 36)).not.toThrow();
    expect(() => priceToSqrtX96("0.000000000000000000000000000000000000001", 36, 0)).toThrow();
    expect(MIN_SQRT_PRICE < MAX_SQRT_PRICE).toBe(true);
  });
});

describe("fullRangeTicks", () => {
  it("is the largest multiple of the spacing within ±887272", () => {
    expect(fullRangeTicks(60)).toEqual([-887220, 887220]);
    expect(fullRangeTicks(1)).toEqual([-887272, 887272]);
  });
});
