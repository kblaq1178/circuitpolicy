import { describe, expect, it } from "vitest";
import { decodeAbiParameters } from "viem";
import {
  amountsForLiquidity,
  decodePositionInfo,
  encodeMint,
  encodeV4SwapInput,
  fullRange,
  getSqrtPriceAtTick,
  liquidityForAmounts,
  tickForPrice,
  withSlippageDown,
  withSlippageUp,
} from "../src/lib/uniswap";

// Vectors from forge test/TapeOutScopeB.t.sol (real PositionManager on the X Layer fork):
// pool LAUNCH(18)/dUSD(6) at 0.05 dUSD per LAUNCH, full range (spacing 60), L = 1e16.
const SQRT = 17715955711429571029610n;
const key = {
  currency0: "0x1111111111111111111111111111111111111111",
  currency1: "0x2222222222222222222222222222222222222222",
  fee: 3000,
  tickSpacing: 60,
  hooks: "0x05792e95d53a1f9f0856b8590097C96A6409E080",
} as const;

describe("uniswap math (ports of v4-core)", () => {
  it("getSqrtPriceAtTick matches TickMath bounds", () => {
    expect(getSqrtPriceAtTick(-887272)).toBe(4295128739n);
    expect(getSqrtPriceAtTick(887272)).toBe(1461446703485210103287273052203988822378723970342n);
    expect(getSqrtPriceAtTick(0)).toBe(1n << 96n);
  });

  it("full range for spacing 60 is ±887220", () => {
    expect(fullRange(60)).toEqual([-887220, 887220]);
  });

  it("mint amounts equal what PositionManager pulled on the fork", () => {
    const [lo, hi] = fullRange(60);
    const { amount0, amount1 } = amountsForLiquidity(SQRT, lo, hi, 10n ** 16n, true);
    expect(amount0).toBe(44721359549995793928184n);
    expect(amount1).toBe(2236067978n);
  });

  it("liquidityForAmounts inverts within rounding", () => {
    const [lo, hi] = fullRange(60);
    const L = liquidityForAmounts(SQRT, lo, hi, 44721359549995793928184n, 2236067978n);
    expect(L <= 10n ** 16n).toBe(true);
    expect(10n ** 16n - L < 10n ** 8n).toBe(true);
  });

  it("tickForPrice lands within one spacing of the pool price", () => {
    // 0.05 dUSD per LAUNCH, token0 = LAUNCH (18), token1 = dUSD (6)
    const t = tickForPrice(0.05, 18, 6, 60);
    expect(Math.abs(t % 60)).toBe(0);
    expect(getSqrtPriceAtTick(t) <= SQRT && SQRT < getSqrtPriceAtTick(t + 60)).toBe(true);
  });

  it("slippage helpers round in the safe direction", () => {
    expect(withSlippageDown(10_000n, 50)).toBe(9_950n);
    expect(withSlippageUp(10_001n, 50)).toBe(10_052n);
  });

  it("decodes PositionInfo ticks (two's complement int24)", () => {
    const enc = (lo: number, hi: number) => (BigInt.asUintN(24, BigInt(hi)) << 32n) | (BigInt.asUintN(24, BigInt(lo)) << 8n);
    expect(decodePositionInfo(enc(-887220, 887220))).toEqual({ tickLower: -887220, tickUpper: 887220, hasSubscriber: false });
  });
});

describe("uniswap calldata", () => {
  it("mint = MINT_POSITION + SETTLE_PAIR with owner recipient", () => {
    const data = encodeMint(key, -887220, 887220, 10n ** 16n, 1n, 2n, "0x3333333333333333333333333333333333333333");
    const [actions, params] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], data);
    expect(actions).toBe("0x020d");
    expect(params).toHaveLength(2);
  });

  it("exact-in swap = 0x06 0x0c 0x0f, settle max = amountIn, take min = amountOutMinimum", () => {
    const data = encodeV4SwapInput({ key, zeroForOne: true, exactInput: true, amount: 50n, limit: 7n });
    const [actions, params] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], data);
    expect(actions).toBe("0x060c0f");
    const [c, settle] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], params[1]);
    expect(c).toBe(key.currency0);
    expect(settle).toBe(50n);
    const [c2, take] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], params[2]);
    expect(c2).toBe(key.currency1);
    expect(take).toBe(7n);
  });

  it("exact-out swap uses 0x08 and settles up to the max input", () => {
    const data = encodeV4SwapInput({ key, zeroForOne: false, exactInput: false, amount: 5n, limit: 90n });
    const [actions, params] = decodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], data);
    expect(actions).toBe("0x080c0f");
    const [c, settle] = decodeAbiParameters([{ type: "address" }, { type: "uint256" }], params[1]);
    expect(c).toBe(key.currency1);
    expect(settle).toBe(90n);
  });
});
