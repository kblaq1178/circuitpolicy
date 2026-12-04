/**
 * Scope B integration, LOCAL fork: the app's own Uniswap library (src/lib/uniswap.ts) driving the OFFICIAL
 * X Layer periphery (PositionManager, Universal Router 2.1.2, V4Quoter, Permit2: same bytecode as mainnet at
 * the pinned fork block) against the seeded fixture pool (Launch Guard: 100 units early, 5,000 after 10,080 min).
 * Every transaction goes through simulateAndSend (the app's send path). Snapshot/revert: re-runnable.
 * Nothing is mocked; nothing touches mainnet.
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWalletClient, http, numberToHex, parseUnits, type Address } from "viem";
import { erc20Abi, stateViewAbi } from "@/lib/abis";
import { ADDR, NETWORKS } from "@/lib/chains";
import { explainError, isPolicyRejection, publicClient, simulateAndSend, type PoolKey } from "@/lib/onchain";
import {
  amountsForLiquidity,
  decodePositionInfo,
  encodeMint,
  encodeRemove,
  fullRange,
  liquidityForAmounts,
  MAX_UINT128,
  permit2Abi,
  positionManagerAbi,
  quoterAbi,
  swapExecuteArgs,
  UNISWAP,
  universalRouterAbi,
  withSlippageDown,
  withSlippageUp,
  type SwapSpec,
} from "@/lib/uniswap";

const net = NETWORKS.local;
const RPC = net.chain.rpcUrls.default.http[0];
const root = path.resolve(__dirname, "../../..");
const dep = JSON.parse(fs.readFileSync(path.join(root, "deployments/local.json"), "utf8"));
const fx = JSON.parse(fs.readFileSync(path.join(root, "deployments/fixture.json"), "utf8"));
const dev = dep.devAccount as Address;
const key: PoolKey = { currency0: dep.token0, currency1: dep.token1, fee: fx.fee, tickSpacing: fx.tickSpacing, hooks: dep.hook };
const c = publicClient(net);
// same transport policy as the app's local wallet: sends are never retried
const wallet = createWalletClient({ account: dev, chain: net.chain, transport: http(RPC, { retryCount: 0, timeout: 60_000 }) });

async function rpc(method: string, params: unknown[] = []) {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}
const send = (call: Parameters<typeof simulateAndSend>[3]) => simulateAndSend(net, wallet, dev, call);
const bal = (t: Address) => c.readContract({ address: t, abi: erc20Abi, functionName: "balanceOf", args: [dev] });
const now = async () => (await c.getBlock()).timestamp;
const sqrtP = async () => (await c.readContract({ address: ADDR.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [fx.poolId] }))[0];
const nonce = () => c.getTransactionCount({ address: dev });
const quote = (zeroForOne: boolean, exactInput: boolean, amount: bigint) =>
  c.simulateContract({ address: UNISWAP.quoter, abi: quoterAbi, functionName: exactInput ? "quoteExactInputSingle" : "quoteExactOutputSingle", args: [{ poolKey: key, zeroForOne, exactAmount: amount, hookData: "0x" }], account: dev });
const swapCall = (s: SwapSpec, deadline: bigint) => ({ address: UNISWAP.universalRouter, abi: universalRouterAbi, functionName: "execute", args: swapExecuteArgs(s, deadline) });

let d0 = 18;
let d1 = 18;
let snap: string;
let tokenId = 0n;
let L = 0n;

async function approve(token: Address, spender: Address, amount: bigint) {
  await send({ address: token, abi: erc20Abi, functionName: "approve", args: [UNISWAP.permit2, amount] });
  await send({ address: UNISWAP.permit2, abi: permit2Abi, functionName: "approve", args: [token, spender, amount, Number((await now()) + 1800n)] });
}

beforeAll(async () => {
  snap = await rpc("evm_snapshot");
  d0 = await c.readContract({ address: key.currency0, abi: erc20Abi, functionName: "decimals" });
  d1 = await c.readContract({ address: key.currency1, abi: erc20Abi, functionName: "decimals" });
});
afterAll(async () => {
  if (snap) await rpc("evm_revert", [snap]);
});

describe("Scope B: official Uniswap v4 periphery on the local X Layer fork", () => {
  it("the periphery is the official deployment (bytecode present, wired to the PoolManager and Permit2)", async () => {
    for (const a of Object.values(UNISWAP)) expect((await c.getCode({ address: a }))?.length ?? 0).toBeGreaterThan(1000);
    const pmAbi = [{ type: "function", name: "poolManager", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] }] as const;
    const p2Abi = [{ type: "function", name: "permit2", stateMutability: "view", inputs: [], outputs: [{ type: "address" }] }] as const;
    expect(await c.readContract({ address: UNISWAP.positionManager, abi: pmAbi, functionName: "poolManager" })).toBe(ADDR.poolManager);
    expect(await c.readContract({ address: UNISWAP.positionManager, abi: p2Abi, functionName: "permit2" })).toBe(UNISWAP.permit2);
    expect(await c.readContract({ address: UNISWAP.universalRouter, abi: pmAbi, functionName: "poolManager" })).toBe(ADDR.poolManager);
  });

  it("mints a full-range position to the wallet; pulls exactly the computed amounts", async () => {
    const [lo, hi] = fullRange(key.tickSpacing);
    const sp = await sqrtP();
    L = liquidityForAmounts(sp, lo, hi, parseUnits("1000", d0), MAX_UINT128);
    const need = amountsForLiquidity(sp, lo, hi, L, true);
    const [max0, max1] = [withSlippageUp(need.amount0, 100), withSlippageUp(need.amount1, 100)];
    await approve(key.currency0, UNISWAP.positionManager, max0);
    await approve(key.currency1, UNISWAP.positionManager, max1);
    const [b0, b1] = [await bal(key.currency0), await bal(key.currency1)];
    tokenId = await c.readContract({ address: UNISWAP.positionManager, abi: positionManagerAbi, functionName: "nextTokenId" });
    await send({ address: UNISWAP.positionManager, abi: positionManagerAbi, functionName: "modifyLiquidities", args: [encodeMint(key, lo, hi, L, max0, max1, dev), (await now()) + 600n] });
    expect(b0 - (await bal(key.currency0))).toBe(need.amount0);
    expect(b1 - (await bal(key.currency1))).toBe(need.amount1);
    expect(await c.readContract({ address: UNISWAP.positionManager, abi: positionManagerAbi, functionName: "ownerOf", args: [tokenId] })).toBe(dev);
    expect(await c.readContract({ address: UNISWAP.positionManager, abi: positionManagerAbi, functionName: "getPositionLiquidity", args: [tokenId] })).toBe(L);
    const [k, info] = await c.readContract({ address: UNISWAP.positionManager, abi: positionManagerAbi, functionName: "getPoolAndPositionInfo", args: [tokenId] });
    expect(k.hooks).toBe(dep.hook);
    expect(decodePositionInfo(info)).toMatchObject({ tickLower: lo, tickUpper: hi });
  });

  it("quotes and executes an allowed swap through the Universal Router; output equals the quote", async () => {
    const amt = parseUnits("50", d0);
    const { result } = await quote(true, true, amt);
    await approve(key.currency0, UNISWAP.universalRouter, amt);
    const [b0, b1] = [await bal(key.currency0), await bal(key.currency1)];
    await send(swapCall({ key, zeroForOne: true, exactInput: true, amount: amt, limit: withSlippageDown(result[0], 50) }, (await now()) + 600n));
    expect(b0 - (await bal(key.currency0))).toBe(amt);
    expect((await bal(key.currency1)) - b1).toBe(result[0]);
  });

  it("a policy-violating swap is caught by the quote and by the send path; nothing is broadcast, balances unchanged", async () => {
    const amt = parseUnits("500", d0);
    const q = await quote(true, true, amt).then(() => undefined, (e) => e);
    expect(isPolicyRejection(q)).toBe(true);
    expect(explainError(q)).toMatch(/SwapRejectedByPolicy/);
    await approve(key.currency0, UNISWAP.universalRouter, amt);
    const [n, b0, b1] = [await nonce(), await bal(key.currency0), await bal(key.currency1)];
    const e = await send(swapCall({ key, zeroForOne: true, exactInput: true, amount: amt, limit: 0n }, (await now()) + 600n)).then(() => undefined, (x) => x);
    expect(isPolicyRejection(e)).toBe(true);
    expect(await nonce()).toBe(n);
    expect(await bal(key.currency0)).toBe(b0);
    expect(await bal(key.currency1)).toBe(b1);
  });

  it("slippage limit: a minimum above the achievable output reverts in simulation (V4TooLittleReceived), not sent", async () => {
    const amt = parseUnits("10", d0);
    const { result } = await quote(true, true, amt);
    await approve(key.currency0, UNISWAP.universalRouter, amt);
    const n = await nonce();
    const e = await send(swapCall({ key, zeroForOne: true, exactInput: true, amount: amt, limit: result[0] + 1n }, (await now()) + 600n)).then(() => undefined, (x) => x);
    expect(explainError(e)).toMatch(/Slippage limit.*V4TooLittleReceived/);
    expect(await nonce()).toBe(n);
  });

  it("exact-output: max-input limit enforced (V4TooMuchRequested); within the limit receives exactly the amount", async () => {
    const out = parseUnits("1", d1);
    const { result } = await quote(true, false, out);
    await approve(key.currency0, UNISWAP.universalRouter, withSlippageUp(result[0], 50));
    const tight = await send(swapCall({ key, zeroForOne: true, exactInput: false, amount: out, limit: result[0] - 1n }, (await now()) + 600n)).then(() => undefined, (x) => x);
    expect(explainError(tight)).toMatch(/V4TooMuchRequested/);
    const b1 = await bal(key.currency1);
    await send(swapCall({ key, zeroForOne: true, exactInput: false, amount: out, limit: withSlippageUp(result[0], 50) }, (await now()) + 600n));
    expect((await bal(key.currency1)) - b1).toBe(out);
  });

  it("deadline: an expired deadline reverts in simulation (router and PositionManager), not sent", async () => {
    const amt = parseUnits("1", d0);
    await approve(key.currency0, UNISWAP.universalRouter, amt);
    const n = await nonce();
    const past = (await now()) - 1n;
    const e1 = await send(swapCall({ key, zeroForOne: true, exactInput: true, amount: amt, limit: 0n }, past)).then(() => undefined, (x) => x);
    expect(explainError(e1)).toMatch(/Deadline passed/);
    const e2 = await send({ address: UNISWAP.positionManager, abi: positionManagerAbi, functionName: "modifyLiquidities", args: [encodeRemove(key, tokenId, 1n, 0n, 0n, dev, false), past] }).then(() => undefined, (x) => x);
    expect(explainError(e2)).toMatch(/Deadline passed/);
    expect(await nonce()).toBe(n);
  });

  it("Launch Guard after the window: 500 allowed, 6,000 rejected (quoter)", async () => {
    await rpc("evm_increaseTime", [numberToHex((fx.tMin + 1) * 60)]);
    await rpc("evm_mine");
    await expect(quote(true, true, parseUnits("500", d0))).resolves.toBeDefined();
    const e = await quote(true, true, parseUnits("6000", d0)).then(() => undefined, (x) => x);
    expect(isPolicyRejection(e)).toBe(true);
  });

  it("removes half, then the rest with burn: tokens return to the wallet, minimums respected, NFT gone", async () => {
    const [lo, hi] = fullRange(key.tickSpacing);
    const half = L / 2n;
    const exp = amountsForLiquidity(await sqrtP(), lo, hi, half, false);
    const [b0, b1] = [await bal(key.currency0), await bal(key.currency1)];
    await send({ address: UNISWAP.positionManager, abi: positionManagerAbi, functionName: "modifyLiquidities", args: [encodeRemove(key, tokenId, half, withSlippageDown(exp.amount0, 100), withSlippageDown(exp.amount1, 100), dev, false), (await now()) + 600n] });
    const [g0, g1] = [(await bal(key.currency0)) - b0, (await bal(key.currency1)) - b1];
    expect(g0 >= withSlippageDown(exp.amount0, 100) && g1 >= withSlippageDown(exp.amount1, 100)).toBe(true);

    // a minimum above what the position holds is refused in simulation
    const tooHigh = await send({ address: UNISWAP.positionManager, abi: positionManagerAbi, functionName: "modifyLiquidities", args: [encodeRemove(key, tokenId, L - half, exp.amount0 * 10n, 0n, dev, true), (await now()) + 600n] }).then(() => undefined, (x) => x);
    expect(explainError(tooHigh)).toMatch(/MinimumAmountInsufficient|minimum/i);

    await send({ address: UNISWAP.positionManager, abi: positionManagerAbi, functionName: "modifyLiquidities", args: [encodeRemove(key, tokenId, L - half, 0n, 0n, dev, true), (await now()) + 600n] });
    await expect(c.readContract({ address: UNISWAP.positionManager, abi: positionManagerAbi, functionName: "ownerOf", args: [tokenId] })).rejects.toThrow();
  });
});
