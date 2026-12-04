/**
 * Official Uniswap v4 periphery on X Layer (chain 196), and on the local fork (identical bytecode at the pinned block).
 * Addresses: Uniswap v4 deployments page (X Layer table), each checked on-chain on 2026-12-04: code present, bytecode
 * identical at fork block 77,561,888 and live, PositionManager.poolManager()/permit2() and every router's poolManager()
 * point at the PoolManager / canonical Permit2. Encodings: forge test/TapeOutScopeB.t.sol against the deployed bytecode.
 *
 * Pure module: math and calldata only (unit-tested); no I/O.
 */
import { encodeAbiParameters, encodeFunctionData, parseAbi, type Address, type Hex } from "viem";
import type { PoolKey } from "./onchain";

export const UNISWAP = {
  positionManager: "0xcF1EAFC6928dC385A342E7C6491d371d2871458b",
  /** Universal Router 2.1.2: newest on the deployments page. Takes the v2 single-swap layout (minHopPriceX36). */
  universalRouter: "0x1cd182C94fcF42277B80DBB9060F88024809E61E",
  quoter: "0x8928074CA1b241D8Ec02815881c1Af11E8bC5219",
  permit2: "0x000000000022D473030F116dDEE9F6B43aC78BA3",
  stateView: "0x76Fd297e2D437cd7f76d50F01AfE6160f86e9990",
} as const satisfies Record<string, Address>;

// ---------------------------------------------------------------------------------------------------- ABIs
export const permit2Abi = parseAbi([
  "function approve(address token, address spender, uint160 amount, uint48 expiration)",
  "function allowance(address user, address token, address spender) view returns (uint160 amount, uint48 expiration, uint48 nonce)",
]);
export const positionManagerAbi = parseAbi([
  "function modifyLiquidities(bytes unlockData, uint256 deadline) payable",
  "function nextTokenId() view returns (uint256)",
  "function getPositionLiquidity(uint256 tokenId) view returns (uint128)",
  "function ownerOf(uint256 tokenId) view returns (address)",
  "function getPoolAndPositionInfo(uint256 tokenId) view returns ((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, uint256 info)",
  "event Transfer(address indexed from, address indexed to, uint256 indexed id)",
]);
export const universalRouterAbi = parseAbi(["function execute(bytes commands, bytes[] inputs, uint256 deadline) payable"]);
export const quoterAbi = parseAbi([
  "function quoteExactInputSingle(((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) returns (uint256 amountOut, uint256 gasEstimate)",
  "function quoteExactOutputSingle(((address currency0, address currency1, uint24 fee, int24 tickSpacing, address hooks) poolKey, bool zeroForOne, uint128 exactAmount, bytes hookData) params) returns (uint256 amountIn, uint256 gasEstimate)",
]);
/** Errors of the periphery, Permit2 and the router, for decoding reverts into plain language. */
export const peripheryErrorsAbi = parseAbi([
  "error V4TooLittleReceived(uint256 minAmountOutReceived, uint256 amountReceived)",
  "error V4TooMuchRequested(uint256 maxAmountInRequested, uint256 amountRequested)",
  "error TransactionDeadlinePassed()",
  "error DeadlinePassed(uint256 deadline)",
  "error MaximumAmountExceeded(uint128 maximumAmount, uint128 amountRequested)",
  "error MinimumAmountInsufficient(uint128 minimumAmount, uint128 amountReceived)",
  "error NotApproved(address caller)",
  "error ExecutionFailed(uint256 commandIndex, bytes message)",
  "error AllowanceExpired(uint256 deadline)",
  "error InsufficientAllowance(uint256 amount)",
]);

// ---------------------------------------------------------------------------------------------------- action codes
// v4-periphery Actions.sol / universal-router Commands.sol (official source, main branch)
export const ACTIONS = {
  DECREASE_LIQUIDITY: 0x01,
  MINT_POSITION: 0x02,
  BURN_POSITION: 0x03,
  SWAP_EXACT_IN_SINGLE: 0x06,
  SWAP_EXACT_OUT_SINGLE: 0x08,
  SETTLE_ALL: 0x0c,
  SETTLE_PAIR: 0x0d,
  TAKE_ALL: 0x0f,
  TAKE_PAIR: 0x11,
} as const;
export const COMMAND_V4_SWAP = 0x10;

// ---------------------------------------------------------------------------------------------------- math (v4-core ports)
export const Q96 = 1n << 96n;
export const MIN_TICK = -887272;
export const MAX_TICK = 887272;
const MAX_UINT256 = (1n << 256n) - 1n;

/** TickMath.getSqrtPriceAtTick, constants copied from lib/v4-core/src/libraries/TickMath.sol. */
export function getSqrtPriceAtTick(tick: number): bigint {
  const abs = BigInt(Math.abs(tick));
  if (abs > BigInt(MAX_TICK)) throw new Error("tick out of range");
  const m: [bigint, bigint][] = [
    [0x2n, 0xfff97272373d413259a46990580e213an], [0x4n, 0xfff2e50f5f656932ef12357cf3c7fdccn],
    [0x8n, 0xffe5caca7e10e4e61c3624eaa0941cd0n], [0x10n, 0xffcb9843d60f6159c9db58835c926644n],
    [0x20n, 0xff973b41fa98c081472e6896dfb254c0n], [0x40n, 0xff2ea16466c96a3843ec78b326b52861n],
    [0x80n, 0xfe5dee046a99a2a811c461f1969c3053n], [0x100n, 0xfcbe86c7900a88aedcffc83b479aa3a4n],
    [0x200n, 0xf987a7253ac413176f2b074cf7815e54n], [0x400n, 0xf3392b0822b70005940c7a398e4b70f3n],
    [0x800n, 0xe7159475a2c29b7443b29c7fa6e889d9n], [0x1000n, 0xd097f3bdfd2022b8845ad8f792aa5825n],
    [0x2000n, 0xa9f746462d870fdf8a65dc1f90e061e5n], [0x4000n, 0x70d869a156d2a1b890bb3df62baf32f7n],
    [0x8000n, 0x31be135f97d08fd981231505542fcfa6n], [0x10000n, 0x9aa508b5b7a84e1c677de54f3e99bc9n],
    [0x20000n, 0x5d6af8dedb81196699c329225ee604n], [0x40000n, 0x2216e584f5fa1ea926041bedfe98n],
    [0x80000n, 0x48a170391f7dc42444e8fa2n],
  ];
  let price = abs & 1n ? 0xfffcb933bd6fad37aa2d162d1a594001n : 1n << 128n;
  for (const [bit, k] of m) if (abs & bit) price = (price * k) >> 128n;
  if (tick > 0) price = MAX_UINT256 / price;
  return (price >> 32n) + (price % (1n << 32n) === 0n ? 0n : 1n);
}

const mulDiv = (a: bigint, b: bigint, d: bigint) => (a * b) / d;
const mulDivUp = (a: bigint, b: bigint, d: bigint) => {
  const p = a * b;
  return p / d + (p % d === 0n ? 0n : 1n);
};
const divUp = (a: bigint, b: bigint) => a / b + (a % b === 0n ? 0n : 1n);

/** SqrtPriceMath.getAmount0Delta / getAmount1Delta (sqrtA < sqrtB). */
export function amount0Delta(sqrtA: bigint, sqrtB: bigint, liq: bigint, roundUp: boolean): bigint {
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  const n1 = liq << 96n;
  const n2 = sqrtB - sqrtA;
  return roundUp ? divUp(mulDivUp(n1, n2, sqrtB), sqrtA) : mulDiv(n1, n2, sqrtB) / sqrtA;
}
export function amount1Delta(sqrtA: bigint, sqrtB: bigint, liq: bigint, roundUp: boolean): bigint {
  if (sqrtA > sqrtB) [sqrtA, sqrtB] = [sqrtB, sqrtA];
  return roundUp ? mulDivUp(liq, sqrtB - sqrtA, Q96) : mulDiv(liq, sqrtB - sqrtA, Q96);
}

/** Token amounts for a liquidity amount at the current price (roundUp = amounts the pool will PULL on a mint). */
export function amountsForLiquidity(sqrtP: bigint, tickLower: number, tickUpper: number, liq: bigint, roundUp: boolean): { amount0: bigint; amount1: bigint } {
  const a = getSqrtPriceAtTick(tickLower);
  const b = getSqrtPriceAtTick(tickUpper);
  if (sqrtP <= a) return { amount0: amount0Delta(a, b, liq, roundUp), amount1: 0n };
  if (sqrtP < b) return { amount0: amount0Delta(sqrtP, b, liq, roundUp), amount1: amount1Delta(a, sqrtP, liq, roundUp) };
  return { amount0: 0n, amount1: amount1Delta(a, b, liq, roundUp) };
}

/** LiquidityAmounts.getLiquidityForAmounts (periphery): the most liquidity that fits both budgets. */
export function liquidityForAmounts(sqrtP: bigint, tickLower: number, tickUpper: number, amount0: bigint, amount1: bigint): bigint {
  const a = getSqrtPriceAtTick(tickLower);
  const b = getSqrtPriceAtTick(tickUpper);
  const l0 = (lo: bigint, hi: bigint, amt: bigint) => mulDiv(amt, mulDiv(lo, hi, Q96), hi - lo);
  const l1 = (lo: bigint, hi: bigint, amt: bigint) => mulDiv(amt, Q96, hi - lo);
  if (sqrtP <= a) return l0(a, b, amount0);
  if (sqrtP < b) {
    const x = l0(sqrtP, b, amount0);
    const y = l1(a, sqrtP, amount1);
    return x < y ? x : y;
  }
  return l1(a, b, amount1);
}

/** Largest/smallest usable ticks for a spacing (full range). */
export function fullRange(tickSpacing: number): [number, number] {
  const max = Math.trunc(MAX_TICK / tickSpacing) * tickSpacing;
  return [-max, max];
}

/** Tick for a human price "1 token0 = price token1", floored to the spacing (float log only chooses the tick). */
export function tickForPrice(price: number, decimals0: number, decimals1: number, tickSpacing: number): number {
  if (!(price > 0) || !Number.isFinite(price)) throw new Error("Enter a positive price");
  const raw = price * 10 ** (decimals1 - decimals0);
  const t = Math.floor(Math.log(raw) / Math.log(1.0001));
  const aligned = Math.floor(t / tickSpacing) * tickSpacing;
  const [lo, hi] = fullRange(tickSpacing);
  return Math.min(hi, Math.max(lo, aligned));
}

/** PositionInfo (v4-periphery PositionInfoLibrary): bits 8-31 tickLower, 32-55 tickUpper, 56-255 truncated pool id. */
export function decodePositionInfo(info: bigint): { tickLower: number; tickUpper: number; hasSubscriber: boolean } {
  const s24 = (x: bigint) => {
    const v = Number(x & 0xffffffn);
    return v >= 0x800000 ? v - 0x1000000 : v;
  };
  return { tickLower: s24(info >> 8n), tickUpper: s24(info >> 32n), hasSubscriber: (info & 0xffn) !== 0n };
}

export const withSlippageDown = (x: bigint, bps: number) => (x * BigInt(10_000 - bps)) / 10_000n;
export const withSlippageUp = (x: bigint, bps: number) => (x * BigInt(10_000 + bps) + 9_999n) / 10_000n;

// ---------------------------------------------------------------------------------------------------- calldata
const POOL_KEY = {
  type: "tuple",
  components: [
    { name: "currency0", type: "address" },
    { name: "currency1", type: "address" },
    { name: "fee", type: "uint24" },
    { name: "tickSpacing", type: "int24" },
    { name: "hooks", type: "address" },
  ],
} as const;

const actionsBytes = (codes: number[]) => (`0x${codes.map((c) => c.toString(16).padStart(2, "0")).join("")}`) as Hex;
const unlock = (codes: number[], params: Hex[]) => encodeAbiParameters([{ type: "bytes" }, { type: "bytes[]" }], [actionsBytes(codes), params]);

/** PositionManager.modifyLiquidities: MINT_POSITION + SETTLE_PAIR. The NFT goes to `owner` (no custody). */
export function encodeMint(key: PoolKey, tickLower: number, tickUpper: number, liquidity: bigint, amount0Max: bigint, amount1Max: bigint, owner: Address): Hex {
  return unlock(
    [ACTIONS.MINT_POSITION, ACTIONS.SETTLE_PAIR],
    [
      encodeAbiParameters(
        [POOL_KEY, { type: "int24" }, { type: "int24" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "address" }, { type: "bytes" }],
        [key, tickLower, tickUpper, liquidity, amount0Max, amount1Max, owner, "0x"],
      ),
      encodeAbiParameters([{ type: "address" }, { type: "address" }], [key.currency0, key.currency1]),
    ],
  );
}

/**
 * DECREASE_LIQUIDITY (with minimums) + TAKE_PAIR to `recipient`. With burn (only when removing everything):
 * DECREASE_LIQUIDITY + BURN_POSITION (liquidity is then 0, so the burn moves no tokens) + TAKE_PAIR.
 */
export function encodeRemove(key: PoolKey, tokenId: bigint, liquidity: bigint, amount0Min: bigint, amount1Min: bigint, recipient: Address, burn: boolean): Hex {
  const take = encodeAbiParameters([{ type: "address" }, { type: "address" }, { type: "address" }], [key.currency0, key.currency1, recipient]);
  const decrease = encodeAbiParameters([{ type: "uint256" }, { type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [tokenId, liquidity, amount0Min, amount1Min, "0x"]);
  if (burn)
    return unlock(
      [ACTIONS.DECREASE_LIQUIDITY, ACTIONS.BURN_POSITION, ACTIONS.TAKE_PAIR],
      [decrease, encodeAbiParameters([{ type: "uint256" }, { type: "uint128" }, { type: "uint128" }, { type: "bytes" }], [tokenId, 0n, 0n, "0x"]), take],
    );
  return unlock([ACTIONS.DECREASE_LIQUIDITY, ACTIONS.TAKE_PAIR], [decrease, take]);
}

/** Human price (token1 per token0) at a tick. Display only. */
export function priceAtTick(tick: number, decimals0: number, decimals1: number): number {
  return 1.0001 ** tick * 10 ** (decimals0 - decimals1);
}

export const MAX_UINT128 = (1n << 128n) - 1n;
export const erc20TransferAbi = parseAbi(["event Transfer(address indexed from, address indexed to, uint256 value)"]);

const singleSwap = <A extends string, L extends string>(amount: A, limit: L) =>
  ({
    type: "tuple",
    components: [
      { name: "poolKey", ...POOL_KEY },
      { name: "zeroForOne", type: "bool" },
      { name: amount, type: "uint128" },
      { name: limit, type: "uint128" },
      { name: "minHopPriceX36", type: "uint256" },
      { name: "hookData", type: "bytes" },
    ],
  }) as const;
const EXACT_IN_SINGLE = singleSwap("amountIn", "amountOutMinimum");
const EXACT_OUT_SINGLE = singleSwap("amountOut", "amountInMaximum");
export interface SwapSpec {
  key: PoolKey;
  zeroForOne: boolean;
  exactInput: boolean;
  /** exact-in: the input amount; exact-out: the output amount (raw) */
  amount: bigint;
  /** exact-in: minimum output; exact-out: maximum input (raw) */
  limit: bigint;
}

/** Universal Router V4_SWAP input: SWAP_EXACT_{IN,OUT}_SINGLE + SETTLE_ALL + TAKE_ALL (v2 layout). */
export function encodeV4SwapInput(s: SwapSpec): Hex {
  const [cin, cout] = s.zeroForOne ? [s.key.currency0, s.key.currency1] : [s.key.currency1, s.key.currency0];
  const swap = s.exactInput
    ? encodeAbiParameters([EXACT_IN_SINGLE], [{ poolKey: s.key, zeroForOne: s.zeroForOne, amountIn: s.amount, amountOutMinimum: s.limit, minHopPriceX36: 0n, hookData: "0x" }])
    : encodeAbiParameters([EXACT_OUT_SINGLE], [{ poolKey: s.key, zeroForOne: s.zeroForOne, amountOut: s.amount, amountInMaximum: s.limit, minHopPriceX36: 0n, hookData: "0x" }]);
  const settleMax = s.exactInput ? s.amount : s.limit;
  const takeMin = s.exactInput ? s.limit : s.amount;
  return unlock(
    [s.exactInput ? ACTIONS.SWAP_EXACT_IN_SINGLE : ACTIONS.SWAP_EXACT_OUT_SINGLE, ACTIONS.SETTLE_ALL, ACTIONS.TAKE_ALL],
    [
      swap,
      encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [cin, settleMax]),
      encodeAbiParameters([{ type: "address" }, { type: "uint256" }], [cout, takeMin]),
    ],
  );
}

/** Arguments for UniversalRouter.execute(commands, inputs, deadline). */
export function swapExecuteArgs(s: SwapSpec, deadline: bigint): readonly [Hex, readonly Hex[], bigint] {
  return [actionsBytes([COMMAND_V4_SWAP]), [encodeV4SwapInput(s)], deadline] as const;
}

export function encodeSwapExecute(s: SwapSpec, deadline: bigint): Hex {
  return encodeFunctionData({ abi: universalRouterAbi, functionName: "execute", args: swapExecuteArgs(s, deadline) });
}

/** Permit2 allowance expiry for a single action: short-lived on purpose (no standing approvals). */
export const permitExpiry = (nowSec: bigint, minutes = 30) => nowSec + BigInt(minutes * 60);
