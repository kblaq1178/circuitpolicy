import {
  BaseError,
  bytesToHex,
  ContractFunctionRevertedError,
  createPublicClient,
  decodeErrorResult,
  encodeAbiParameters,
  http,
  keccak256,
  toFunctionSelector,
  type Address,
  type Hex,
  type PublicClient,
  type Abi,
  type TransactionReceipt,
  type WalletClient,
} from "viem";
import { walletErrorInfo } from "./walletErrors";
import { circuitsAbi, factoryAbi, hookAbi, poolManagerAbi, transistorsAbi } from "./abis";
import { ADDR, MAINNET_LOG_RANGE, MAINNET_POOLS, type Network } from "./chains";
import { hexToBytes } from "./netlist";
import { peripheryErrorsAbi } from "./uniswap";

const clients = new Map<number, PublicClient>();
export function publicClient(net: Network): PublicClient {
  let c = clients.get(net.chain.id);
  if (!c) {
    // Bounded: each request times out after 15 s and is retried at most twice (viem backs off between tries).
    c = createPublicClient({ chain: net.chain, transport: http(net.chain.rpcUrls.default.http[0], { timeout: 15_000, retryCount: 2 }) }) as PublicClient;
    clients.set(net.chain.id, c);
  }
  return c;
}

export interface OnchainCircuit {
  processor: Address;
  circuitId: bigint;
  isTapeOutProcessor: boolean;
  nIn: number;
  nOut: number;
  nState: number;
  gates: number;
  netlist: Uint8Array;
  netlistHash: Hex;
  owner?: Address;
}

export async function readCircuit(net: Network, processor: Address, circuitId: bigint): Promise<OnchainCircuit> {
  const c = publicClient(net);
  const [isCpu, info, nl] = await Promise.all([
    c.readContract({ address: ADDR.tapeoutFactory, abi: factoryAbi, functionName: "isCPU", args: [processor] }),
    c.readContract({ address: processor, abi: circuitsAbi, functionName: "circuitInfo", args: [circuitId] }),
    c.readContract({ address: processor, abi: circuitsAbi, functionName: "netlist", args: [circuitId] }),
  ]);
  let owner: Address | undefined;
  try {
    owner = await c.readContract({ address: processor, abi: circuitsAbi, functionName: "ownerOf", args: [circuitId] });
  } catch {
    owner = undefined;
  }
  const bytes = hexToBytes(nl);
  return {
    processor,
    circuitId,
    isTapeOutProcessor: isCpu,
    nIn: info[0],
    nOut: info[1],
    nState: info[2],
    gates: info[3],
    netlist: bytes,
    netlistHash: keccak256(nl),
    owner,
  };
}

/** LIVE read-only evaluation on the processor (eth_call to eval). */
export async function liveEval(net: Network, processor: Address, circuitId: bigint, input: Uint8Array): Promise<Uint8Array> {
  const out = await publicClient(net).readContract({
    address: processor,
    abi: circuitsAbi,
    functionName: "eval",
    args: [circuitId, bytesToHex(input)],
  });
  return hexToBytes(out);
}

export interface PublicationCosts {
  deployFeeBem: bigint; // processor creation
  protocolFeeBem: bigint; // per mint call
  tapeoutFeeOkb?: bigint; // per circuit (read from an existing processor)
  mintPriceBem?: bigint; // per gate, set by the processor's creator
  bem: Address;
}

export async function readPublicationCosts(net: Network, processor?: Address): Promise<PublicationCosts> {
  const c = publicClient(net);
  const [deployFeeBem, protocolFeeBem, bem] = await Promise.all([
    c.readContract({ address: ADDR.tapeoutFactory, abi: factoryAbi, functionName: "deployFee" }),
    c.readContract({ address: ADDR.tapeoutFactory, abi: factoryAbi, functionName: "protocolFee" }),
    c.readContract({ address: ADDR.tapeoutFactory, abi: factoryAbi, functionName: "bem" }),
  ]);
  const out: PublicationCosts = { deployFeeBem, protocolFeeBem, bem };
  if (processor) {
    out.tapeoutFeeOkb = await c.readContract({ address: processor, abi: circuitsAbi, functionName: "TAPEOUT_FEE" });
    const tr = await c.readContract({ address: processor, abi: circuitsAbi, functionName: "transistors" });
    out.mintPriceBem = await c.readContract({ address: tr, abi: transistorsAbi, functionName: "mintPrice" });
  }
  return out;
}

export interface PoolKey {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  hooks: Address;
}

export function poolIdOf(key: PoolKey): Hex {
  return keccak256(
    encodeAbiParameters(
      [{ type: "address" }, { type: "address" }, { type: "uint24" }, { type: "int24" }, { type: "address" }],
      [key.currency0, key.currency1, key.fee, key.tickSpacing, key.hooks],
    ),
  );
}

export interface BoundPolicy {
  poolId: Hex;
  creator: Address;
  processor: Address;
  circuitId: bigint;
  nIn: number;
  inputBytes: number;
  initTime: bigint;
  unit0: bigint;
  unit1: bigint;
  gasLimit: bigint;
  netlistHash: Hex;
  key?: PoolKey;
  bindTx?: Hex;
  blockNumber?: bigint;
}

export async function readPolicy(net: Network, hook: Address, poolId: Hex): Promise<BoundPolicy | undefined> {
  const p = await publicClient(net).readContract({ address: hook, abi: hookAbi, functionName: "policyOf", args: [poolId] });
  if (p.creator === "0x0000000000000000000000000000000000000000") return undefined;
  return { poolId, ...p };
}

/**
 * Event scan that respects the RPC's block-range limit: one request on the local fork; on mainnet, windows of
 * MAINNET_LOG_RANGE blocks (6 in flight), covering at most `maxBlocks` from `fromBlock`. `truncated` says whether
 * the scan stopped before the latest block, so callers can say so instead of implying completeness.
 */
export async function scanEvents<T>(
  net: Network,
  fetchRange: (fromBlock: bigint, toBlock: bigint) => Promise<T[]>,
  fromBlock: bigint,
  maxBlocks = 20_000n,
): Promise<{ events: T[]; scannedTo: bigint; truncated: boolean }> {
  const latest = await publicClient(net).getBlockNumber();
  if (net.isLocal) return { events: await fetchRange(fromBlock, latest), scannedTo: latest, truncated: false };
  const end = fromBlock + maxBlocks - 1n < latest ? fromBlock + maxBlocks - 1n : latest;
  const windows: [bigint, bigint][] = [];
  for (let f = fromBlock; f <= end; f += MAINNET_LOG_RANGE) windows.push([f, f + MAINNET_LOG_RANGE - 1n < end ? f + MAINNET_LOG_RANGE - 1n : end]);
  const out: T[][] = new Array(windows.length);
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(6, windows.length) }, async () => {
      while (next < windows.length) {
        const i = next++;
        out[i] = await withRetry(() => fetchRange(windows[i][0], windows[i][1]));
      }
    }),
  );
  return { events: out.flat(), scannedTo: end, truncated: end < latest };
}

/**
 * First block whose timestamp is >= `ts`. Interpolation search on block timestamps (a handful of reads when block
 * times are steady), falling back to halving the range whenever interpolation does not shrink it enough.
 */
async function firstBlockAtOrAfter(net: Network, ts: bigint): Promise<bigint> {
  const c = publicClient(net);
  const timeOf = async (n: bigint) => (await withRetry(() => c.getBlock({ blockNumber: n }))).timestamp;
  let hi = await withRetry(() => c.getBlockNumber());
  let tHi = await timeOf(hi);
  if (tHi < ts) return hi + 1n;
  // Start from a recent window (blocks at least 0.1 s apart); fall back to genesis if the target is older.
  let lo = hi - (tHi - ts) * 10n - 1n;
  if (lo < 0n) lo = 0n;
  let tLo = await timeOf(lo);
  if (tLo >= ts && lo > 0n) [lo, tLo] = [0n, await timeOf(0n)];
  if (tLo >= ts) return lo; // invariant from here: answer in (lo, hi]
  while (hi - lo > 1n) {
    let mid = tHi > tLo ? lo + ((ts - tLo) * (hi - lo)) / (tHi - tLo) : (lo + hi) / 2n;
    if (mid <= lo) mid = lo + 1n;
    if (mid >= hi) mid = hi - 1n;
    const tMid = await timeOf(mid);
    const before = hi - lo;
    if (tMid < ts) [lo, tLo] = [mid, tMid];
    else [hi, tHi] = [mid, tMid];
    if ((hi - lo) * 4n > before * 3n) {
      // interpolation made little progress: halve instead
      const m = (lo + hi) / 2n;
      const tm = await timeOf(m);
      if (tm < ts) [lo, tLo] = [m, tm];
      else [hi, tHi] = [m, tm];
    }
  }
  return hi;
}

/**
 * Mainnet lookup of a pool that is not in the release configuration. The hook records the creation block's
 * timestamp (initTime) in the binding, and the pool is created in that same block, so the PoolManager's
 * Initialize event is found by locating that block and reading one log range from it. No unbounded scan.
 * The key is accepted only if it hashes to the requested id and names this hook.
 */
async function findBoundPoolKeyMainnet(net: Network, hook: Address, poolId: Hex): Promise<{ key: PoolKey; block: bigint } | undefined> {
  const p = await withRetry(() => readPolicy(net, hook, poolId));
  if (!p) return undefined;
  const c = publicClient(net);
  const from = await firstBlockAtOrAfter(net, p.initTime);
  const latest = await withRetry(() => c.getBlockNumber());
  const to = from + MAINNET_LOG_RANGE - 1n < latest ? from + MAINNET_LOG_RANGE - 1n : latest;
  const inits = await withRetry(() =>
    c.getContractEvents({ address: ADDR.poolManager, abi: poolManagerAbi, eventName: "Initialize", args: { id: poolId }, fromBlock: from, toBlock: to }),
  );
  for (const e of inits) {
    const key: PoolKey = { currency0: e.args.currency0!, currency1: e.args.currency1!, fee: e.args.fee!, tickSpacing: e.args.tickSpacing!, hooks: e.args.hooks! };
    if (key.hooks.toLowerCase() === hook.toLowerCase() && poolIdOf(key).toLowerCase() === poolId.toLowerCase()) return { key, block: e.blockNumber };
  }
  return undefined;
}

/**
 * PoolKey and creation block for a pool id. Local fork: the Initialize event. Mainnet: the release configuration,
 * else (a pool bound after this build) the binding's creation time locates the Initialize event.
 */
export async function findPoolKey(net: Network, hook: Address, poolId: Hex, localFromBlock: bigint): Promise<{ key: PoolKey; block: bigint } | undefined> {
  if (!net.isLocal) {
    for (const k of MAINNET_POOLS) {
      const key: PoolKey = { currency0: k.currency0, currency1: k.currency1, fee: k.fee, tickSpacing: k.tickSpacing, hooks: hook };
      if (poolIdOf(key).toLowerCase() === poolId.toLowerCase()) return { key, block: BigInt(k.block) };
    }
    return findBoundPoolKeyMainnet(net, hook, poolId);
  }
  const inits = await publicClient(net).getContractEvents({ address: ADDR.poolManager, abi: poolManagerAbi, eventName: "Initialize", args: { id: poolId }, fromBlock: localFromBlock });
  const e = inits[0];
  if (!e) return undefined;
  return { key: { currency0: e.args.currency0!, currency1: e.args.currency1!, fee: e.args.fee!, tickSpacing: e.args.tickSpacing!, hooks: e.args.hooks! }, block: e.blockNumber };
}

/** All bindings, from PolicyBound + Initialize events (local fork) or the configured pools (mainnet). No invented history. */
export async function listPolicies(net: Network, hook: Address, fromBlock: bigint): Promise<BoundPolicy[]> {
  const c = publicClient(net);
  if (!net.isLocal) {
    const out: BoundPolicy[] = [];
    for (const k of MAINNET_POOLS) {
      const key: PoolKey = { currency0: k.currency0, currency1: k.currency1, fee: k.fee, tickSpacing: k.tickSpacing, hooks: hook };
      const p = await readPolicy(net, hook, poolIdOf(key));
      if (!p) continue; // configured but not bound by this hook: not shown
      const ev = await c.getContractEvents({ address: hook, abi: hookAbi, eventName: "PolicyBound", args: { poolId: p.poolId }, fromBlock: BigInt(k.block), toBlock: BigInt(k.block) });
      out.push({ ...p, key, bindTx: ev[0]?.transactionHash, blockNumber: BigInt(k.block) });
    }
    return out;
  }
  const [bound, inits] = await Promise.all([
    c.getContractEvents({ address: hook, abi: hookAbi, eventName: "PolicyBound", fromBlock }),
    c.getContractEvents({ address: ADDR.poolManager, abi: poolManagerAbi, eventName: "Initialize", args: {}, fromBlock }),
  ]);
  const keys = new Map<string, PoolKey>();
  for (const e of inits) {
    if (e.args.hooks?.toLowerCase() !== hook.toLowerCase()) continue;
    keys.set(e.args.id!.toLowerCase(), {
      currency0: e.args.currency0!,
      currency1: e.args.currency1!,
      fee: e.args.fee!,
      tickSpacing: e.args.tickSpacing!,
      hooks: e.args.hooks!,
    });
  }
  const out: BoundPolicy[] = [];
  for (const e of bound) {
    const a = e.args;
    const p = await readPolicy(net, hook, a.poolId!);
    if (!p) continue;
    out.push({ ...p, key: keys.get(a.poolId!.toLowerCase()), bindTx: e.transactionHash, blockNumber: e.blockNumber });
  }
  return out.reverse();
}
const decodeAbis = [...hookAbi, ...poolManagerAbi, ...peripheryErrorsAbi];
const POLICY_SELECTOR = toFunctionSelector("SwapRejectedByPolicy(bytes32,uint256)").slice(2);
const PLAIN: Record<string, string> = {
  V4TooLittleReceived: "Slippage limit: the swap would return less than your minimum output",
  V4TooMuchRequested: "Slippage limit: the swap would need more input than your maximum",
  TransactionDeadlinePassed: "Deadline passed: the transaction expired before execution",
  DeadlinePassed: "Deadline passed: the transaction expired before execution",
  MaximumAmountExceeded: "The position needs more tokens than the maximum you allowed (price moved)",
  MinimumAmountInsufficient: "Removal would return less than your minimum (price moved)",
  NotApproved: "You are not the owner or an approved operator of this position",
  AllowanceExpired: "Permit2 allowance expired: approve again",
  InsufficientAllowance: "Permit2 allowance too low: approve again",
};

/** Human-readable failure reason, unwrapping v4's WrappedError around hook reverts. */
export function explainError(err: unknown): string {
  const raw = revertData(err);
  if (raw) {
    const d = decodeNested(raw);
    if (d) return d;
  }
  if (err instanceof BaseError) return err.shortMessage;
  if (err instanceof Error) return err.message;
  // a raw wallet (EIP-1193) error: a plain { code, message } object, never "[object Object]"
  const { code, message } = walletErrorInfo(err);
  if (code === 4001) return "You declined the request in your wallet.";
  return message ? (code !== undefined ? `${message} (code ${code})` : message) : "Unknown error (no message from the wallet or node)";
}

function revertData(err: unknown): Hex | undefined {
  if (!(err instanceof BaseError)) return undefined;
  const r = err.walk((e) => e instanceof ContractFunctionRevertedError) as ContractFunctionRevertedError | null;
  if (r?.raw) return r.raw;
  const withData = err.walk((e) => typeof (e as { data?: unknown }).data === "string") as { data?: Hex } | null;
  return withData?.data;
}

function decodeNested(data: Hex, depth = 0): string | undefined {
  try {
    const d = decodeErrorResult({ abi: decodeAbis, data });
    if (d.errorName === "WrappedError" && depth < 3) {
      const reason = (d.args as readonly unknown[])[2] as Hex;
      return decodeNested(reason, depth + 1) ?? "Hook call failed";
    }
    if (d.errorName === "ExecutionFailed" && depth < 3) {
      const inner = (d.args as readonly unknown[])[1] as Hex;
      return decodeNested(inner, depth + 1) ?? "Router command failed";
    }
    if (PLAIN[d.errorName]) {
      const a = (d.args ?? []) as readonly unknown[];
      return a.length ? `${PLAIN[d.errorName]} (${d.errorName}: ${a.map(String).join(", ")})` : `${PLAIN[d.errorName]} (${d.errorName})`;
    }
    if (d.errorName === "SwapRejectedByPolicy") {
      const size = (d.args as readonly unknown[])[1] as bigint;
      return `SwapRejectedByPolicy: the pool's circuit returned 0 for size ${size.toString()} units`;
    }
    return d.errorName;
  } catch {
    // Some wrappers (e.g. the Quoter) re-encode the revert in their own error type: find the policy error inside.
    const i = data.toLowerCase().indexOf(POLICY_SELECTOR, 2);
    if (i > 2 && depth < 3) return decodeNested(("0x" + data.slice(i, i + 8 + 128)) as Hex, depth + 1);
    return undefined;
  }
}

/**
 * Bounded retry for READS (never for sends): up to `attempts` tries with linear backoff. For transient RPC
 * failures, e.g. a local fork that must fetch cold state from the upstream X Layer RPC. The last error is
 * rethrown, so callers still show a real failure rather than invented data.
 */
export async function withRetry<T>(f: () => Promise<T>, attempts = 3, delayMs = 1_000): Promise<T> {
  let last: unknown;
  for (let i = 0; i < attempts; i++) {
    try {
      return await f();
    } catch (e) {
      last = e;
      if (i < attempts - 1) await new Promise((r) => setTimeout(r, delayMs * (i + 1)));
    }
  }
  throw last;
}

/**
 * Simulate, then send exactly the simulated request, then wait (bounded) for the receipt.
 * A call that would revert (e.g. SwapRejectedByPolicy) throws the decoded error from the simulation and is
 * never broadcast. Without the simulation, a JSON-RPC account (anvil's unlocked test account) broadcasts the
 * doomed transaction, it is mined and reverts, and the revert reason is lost.
 */
export async function simulateAndSend(
  net: Network,
  wallet: WalletClient,
  account: Address,
  call: { address: Address; abi: Abi; functionName: string; args?: readonly unknown[]; value?: bigint },
  receiptTimeoutMs = 60_000,
): Promise<{ hash: Hex; receipt: TransactionReceipt }> {
  const c = publicClient(net);
  const { request } = await c.simulateContract({ ...call, account } as never);
  const hash = await wallet.writeContract({ ...(request as object), chain: net.chain } as never);
  const receipt = await c.waitForTransactionReceipt({ hash, timeout: receiptTimeoutMs });
  if (receipt.status !== "success") throw new Error("Transaction reverted on-chain.");
  return { hash, receipt };
}

export function isPolicyRejection(err: unknown): boolean {
  return explainError(err).startsWith("SwapRejectedByPolicy");
}
