/** Pool-creation helpers (pure; unit-tested). */

export const MIN_SQRT_PRICE = 4295128739n;
export const MAX_SQRT_PRICE = 1461446703485210103287273052203988822378723970342n;

export const FEE_TIERS = [
  { fee: 100, tickSpacing: 1, label: "0.01%" },
  { fee: 500, tickSpacing: 10, label: "0.05%" },
  { fee: 3000, tickSpacing: 60, label: "0.30%" },
  { fee: 10000, tickSpacing: 200, label: "1.00%" },
] as const;

export function isqrt(n: bigint): bigint {
  if (n < 0n) throw new Error("negative");
  if (n < 2n) return n;
  // Integer Newton from an upper bound 2^ceil(bits/2) >= sqrt(n): decreases monotonically to floor(sqrt(n))
  // in O(log bits) steps. (A float seed is NOT used: for n ~ 1e56 it is off by ~1e12, and stepping by ±1 hangs.)
  let x = 1n << BigInt(Math.ceil(n.toString(2).length / 2));
  for (;;) {
    const y = (x + n / x) >> 1n;
    if (y >= x) return x;
    x = y;
  }
}

/** Parse a positive decimal string into numerator/denominator. */
export function parseDecimal(s: string): { num: bigint; den: bigint } {
  if (!/^\d+(\.\d+)?$/.test(s.trim())) throw new Error("Enter a positive decimal number");
  const [i, f = ""] = s.trim().split(".");
  const num = BigInt(i + f);
  const den = 10n ** BigInt(f.length);
  if (num === 0n) throw new Error("Price must be greater than zero");
  return { num, den };
}

/**
 * sqrtPriceX96 for "1 token0 = price token1" in human units, accounting for decimals.
 * raw price = price * 10^d1 / 10^d0;  sqrtPriceX96 = floor(sqrt(raw price) * 2^96)
 */
export function priceToSqrtX96(price: string, decimals0: number, decimals1: number): bigint {
  const { num, den } = parseDecimal(price);
  const n = num * 10n ** BigInt(decimals1) * (1n << 192n);
  const d = den * 10n ** BigInt(decimals0);
  const s = isqrt(n / d);
  if (s < MIN_SQRT_PRICE || s >= MAX_SQRT_PRICE) throw new Error("Price is outside Uniswap v4's supported range");
  return s;
}

export function fullRangeTicks(tickSpacing: number): [number, number] {
  const max = Math.floor(887272 / tickSpacing) * tickSpacing;
  return [-max, max];
}
