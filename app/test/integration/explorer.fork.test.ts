/**
 * Pool Explorer, isolated, against the LOCAL fork fixture (script/SeedFixture.s.sol). Needs the fork:
 *   scripts\local-fork.ps1, then forge script script/SeedFixture.s.sol ... (see app/README.md)
 * Runs the app's OWN data path (readPolicy, readCircuit, recognize, getSlot0, the enforcement simulate/send)
 * against real contracts and times every call. Fork state is snapshotted and reverted, so it is re-runnable.
 * Nothing is mocked; nothing touches mainnet.
 */
import fs from "node:fs";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createWalletClient, http, numberToHex, parseUnits, type Address, type Hex } from "viem";
import { erc20Abi, poolManagerAbi, stateViewAbi, swapRouterAbi } from "@/lib/abis";
import { ADDR, NETWORKS } from "@/lib/chains";
import { explainError, isPolicyRejection, poolIdOf, publicClient, readCircuit, readPolicy, simulateAndSend, type PoolKey } from "@/lib/onchain";
import { MAX_SQRT_PRICE, MIN_SQRT_PRICE } from "@/lib/pool";
import { recognize } from "@/lib/recognize";

const net = NETWORKS.local;
const RPC = net.chain.rpcUrls.default.http[0];
const root = path.resolve(__dirname, "../../..");
const dep = JSON.parse(fs.readFileSync(path.join(root, "deployments/local.json"), "utf8"));
const fx = JSON.parse(fs.readFileSync(path.join(root, "deployments/fixture.json"), "utf8"));
const dev = dep.devAccount as Address;

const timings: [string, number][] = [];
async function timed<T>(label: string, f: () => Promise<T>, boundMs = 15_000): Promise<T> {
  const t = performance.now();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    return await Promise.race([
      f(),
      new Promise<never>((_, rej) => (timer = setTimeout(() => rej(new Error(`${label}: no answer within ${boundMs} ms`)), boundMs))),
    ]);
  } finally {
    clearTimeout(timer);
    timings.push([label, Math.round(performance.now() - t)]);
  }
}
async function rpc(method: string, params: unknown[] = []) {
  const r = await fetch(RPC, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }) });
  const j = await r.json();
  if (j.error) throw new Error(`${method}: ${j.error.message}`);
  return j.result;
}

const key: PoolKey = { currency0: dep.token0, currency1: dep.token1, fee: fx.fee, tickSpacing: fx.tickSpacing, hooks: dep.hook };
const c = publicClient(net);
const wallet = createWalletClient({ account: dev, chain: net.chain, transport: http(RPC) });
const swapCall = (amount: string) => ({
  address: dep.swapRouter as Address,
  abi: swapRouterAbi,
  functionName: "swap" as const,
  args: [
    key,
    { zeroForOne: true, amountSpecified: -parseUnits(amount, 18), sqrtPriceLimitX96: MIN_SQRT_PRICE + 1n },
    { takeClaims: false, settleUsingBurn: false },
    "0x" as Hex,
  ] as const,
});

let snap: string;
beforeAll(async () => {
  snap = await rpc("evm_snapshot");
});
afterAll(async () => {
  if (snap) await rpc("evm_revert", [snap]);
  console.log("\nPool Explorer call timings (local fork):\n" + timings.map(([l, ms]) => `  ${String(ms).padStart(6)} ms  ${l}`).join("\n"));
});

describe("Pool Explorer against the seeded local fixture", () => {
  it("fixture is still inside its launch window (fork time follows the wall clock)", async () => {
    const now = (await c.getBlock()).timestamp;
    const ageMin = Number(now - BigInt(fx.initTime)) / 60;
    if (ageMin >= fx.tMin) throw new Error(`Fixture launch window expired (pool age ${ageMin.toFixed(0)} min >= tMin ${fx.tMin}): restart scripts\\local-fork.ps1`);
  });

  it("derives the fixture's pool id from its key", () => {
    expect(poolIdOf(key)).toBe(fx.poolId);
  });

  it("reads the binding, the circuit and the pool state exactly as the page does", async () => {
    const policy = await timed("hook.policyOf (readPolicy)", () => readPolicy(net, dep.hook, fx.poolId));
    expect(policy?.processor.toLowerCase()).toBe(fx.processor.toLowerCase());
    expect(policy?.circuitId).toBe(BigInt(fx.circuitId));
    expect(policy?.unit0).toBe(10n ** 18n);
    expect(policy?.unit1).toBe(50_000n);
    expect(policy?.netlistHash).toBe(fx.netlistHash);

    const inits = await timed("PoolManager Initialize logs", () =>
      c.getContractEvents({ address: ADDR.poolManager, abi: poolManagerAbi, eventName: "Initialize", args: { id: fx.poolId }, fromBlock: BigInt(dep.forkBlock) + 1n }),
    );
    expect(inits.length).toBe(1);
    expect(inits[0].args.fee).toBe(fx.fee);

    const circuit = await timed("readCircuit (isCPU, circuitInfo, netlist, ownerOf)", () => readCircuit(net, policy!.processor, policy!.circuitId));
    expect(circuit.isTapeOutProcessor).toBe(true);
    expect(circuit.gates).toBe(fx.gates);
    expect(circuit.netlistHash).toBe(fx.netlistHash);

    const params = await timed("recognize (local recompilation proof)", async () => recognize(circuit.netlist, circuit.nIn, circuit.nOut));
    expect(params).toEqual({ template: "launchGuard", kEarly: fx.kEarly, tMin: fx.tMin, kLate: fx.kLate });

    const syms = await timed("token symbol/decimals x2", () =>
      Promise.all([key.currency0, key.currency1].flatMap((a) => [c.readContract({ address: a, abi: erc20Abi, functionName: "symbol" }), c.readContract({ address: a, abi: erc20Abi, functionName: "decimals" })])),
    );
    expect(syms).toEqual(["LAUNCH", 18, "dUSD", 6]);

    const [sqrtP] = await timed("StateView.getSlot0", () => c.readContract({ address: ADDR.stateView, abi: stateViewAbi, functionName: "getSlot0", args: [fx.poolId] }));
    expect(sqrtP).toBe(17715955711429571029610n);
    const liq = await timed("StateView.getLiquidity", () => c.readContract({ address: ADDR.stateView, abi: stateViewAbi, functionName: "getLiquidity", args: [fx.poolId] }));
    expect(liq).toBe(5n * 10n ** 17n);
    await timed("getBlock (latest)", () => c.getBlock());
  });

  it("Check on-chain: 50 LAUNCH allowed, 500 rejected with the decoded policy error (minute 0)", async () => {
    await timed("simulate swap 50 (allowed)", () => c.simulateContract({ ...swapCall("50"), account: dev }));
    const e = await timed("simulate swap 500 (rejected)", () => c.simulateContract({ ...swapCall("500"), account: dev }).then(() => undefined, (x) => x));
    expect(e).toBeDefined();
    expect(isPolicyRejection(e)).toBe(true);
    expect(explainError(e)).toContain("size 500 units");
  });

  it("Swap: the page's send path (simulateAndSend): 50 executes; 500 is rejected with its reason and NOT broadcast", async () => {
    const ok = await timed("simulateAndSend swap 50 (simulate, send, receipt)", () => simulateAndSend(net, wallet, dev, swapCall("50"), 30_000), 40_000);
    expect(ok.receipt.status).toBe("success");

    const nonceBefore = await c.getTransactionCount({ address: dev });
    const e = await timed("simulateAndSend swap 500 (must throw before broadcast)", () => simulateAndSend(net, wallet, dev, swapCall("500"), 30_000).then(() => undefined, (x) => x));
    expect(e).toBeDefined();
    expect(isPolicyRejection(e)).toBe(true);
    expect(explainError(e)).toContain("size 500 units");
    expect(await c.getTransactionCount({ address: dev })).toBe(nonceBefore); // nothing was sent
  });

  it("regression evidence: a bare writeContract from the unlocked account DOES broadcast the rejected swap (why the page simulates first)", async () => {
    const h = (await wallet.writeContract({ ...swapCall("500"), chain: net.chain })) as Hex;
    const r = await c.waitForTransactionReceipt({ hash: h, timeout: 30_000 });
    expect(r.status).toBe("reverted"); // mined, reverted, revert reason not in the receipt
  });
  it("after the launch window (warp tMin + 1 minutes): 500 allowed, 6,000 rejected", async () => {
    await timed("evm_increaseTime + evm_mine", async () => {
      await rpc("evm_increaseTime", [numberToHex((fx.tMin + 1) * 60)]);
      await rpc("evm_mine");
    });
    await timed("simulate swap 500 after window (allowed)", () => c.simulateContract({ ...swapCall("500"), account: dev }));
    const e = await timed("simulate swap 6000 after window (rejected)", () => c.simulateContract({ ...swapCall("6000"), account: dev }).then(() => undefined, (x) => x));
    expect(isPolicyRejection(e)).toBe(true);
    expect(MAX_SQRT_PRICE > MIN_SQRT_PRICE).toBe(true);
  });
});
