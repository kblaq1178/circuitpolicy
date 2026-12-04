import { defineChain, type Address, type Chain } from "viem";

export const XLAYER_CHAIN_ID = 196;
export const LOCAL_CHAIN_ID = 31337;

export const xlayer = defineChain({
  id: XLAYER_CHAIN_ID,
  name: "X Layer",
  nativeCurrency: { name: "OKB", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: ["https://rpc.xlayer.tech"] } },
  blockExplorers: { default: { name: "OKLink", url: "https://www.oklink.com/x-layer" } },
});

export const xlayerFork = defineChain({
  id: LOCAL_CHAIN_ID,
  name: "X Layer fork (local)",
  nativeCurrency: { name: "OKB (local)", symbol: "OKB", decimals: 18 },
  rpcUrls: { default: { http: [process.env.NEXT_PUBLIC_LOCAL_RPC ?? "http://127.0.0.1:8545"] } },
  testnet: true,
});

export type NetworkKey = "local" | "mainnet";

/** Public mainnet release build (NEXT_PUBLIC_RELEASE=mainnet): no local-fork network, no local deployment files. */
export const RELEASE_MAINNET = process.env.NEXT_PUBLIC_RELEASE === "mainnet";

export interface Network {
  key: NetworkKey;
  chain: Chain;
  label: string;
  isLocal: boolean;
  /** Writes (publication, binding, swaps) allowed from this app? Mainnet writes are off until approved. */
  writesEnabled: boolean;
}

export const NETWORKS: Record<NetworkKey, Network> = {
  local: { key: "local", chain: xlayerFork, label: "Local X Layer fork", isLocal: true, writesEnabled: true },
  mainnet: {
    key: "mainnet",
    chain: xlayer,
    label: "X Layer mainnet",
    isLocal: false,
    writesEnabled: process.env.NEXT_PUBLIC_ENABLE_MAINNET_WRITES === "true",
  },
};

export function networkForChainId(id: number | undefined): Network | undefined {
  if (id === XLAYER_CHAIN_ID) return NETWORKS.mainnet;
  if (id === LOCAL_CHAIN_ID) return NETWORKS.local;
  return undefined;
}

/** Verified on X Layer mainnet. The same addresses exist on the local fork. */
export const ADDR = {
  poolManager: "0x360E68faCcca8cA495c1B759Fd9EEe466db9FB32",
  stateView: "0x76fd297e2d437cd7f76d50f01afe6160f86e9990",
  tapeoutFactory: "0x1f09DAeFA827f02CBb40967cc91b259763760761",
  factorySafe: "0xB3D85b42A045c1A88D800CAD0F55d2566a4D3138",
  processorBeacon: "0xf70d1ed4f62CF3780157B0b421b7E2F45bD0991C",
  bem: "0x60e62efa9405d6873c5deabd4e6cc91c25363952",
  create2Deployer: "0x4e59b44847b379578588920cA78FbF26c0B4956C",
} as const satisfies Record<string, Address>;

/** Third-party processors already live on mainnet (useful for read-only inspection). */
export const KNOWN_PROCESSORS: { label: string; address: Address; circuit: number }[] = [
  { label: "TapeGate (third party), circuit 1", address: "0xB57A16b229594393D6aed95FD3279442c470De8d", circuit: 1 },
  { label: "ProofDrop (third party), circuit 1", address: "0xfdBAb05882Fad8556e4f64f74e8532e95CcE7CAc", circuit: 1 },
];

/**
 * Mainnet pools the release build knows about: the public X Layer RPC serves eth_getLogs over at most 100 blocks
 * (measured 2026-12-04), so mainnet pages cannot discover pools from events. Each entry is a PoolKey (without hooks:
 * always this hook) and its creation block, set at release time from the bindAndInitialize receipt:
 *   NEXT_PUBLIC_MAINNET_POOLS=[{"currency0":"0x..","currency1":"0x..","fee":3000,"tickSpacing":60,"block":77600000}]
 * Trustless: the app derives the pool id from the key and reads the binding from the hook (policyOf).
 */
export interface KnownPool {
  currency0: Address;
  currency1: Address;
  fee: number;
  tickSpacing: number;
  block: number;
}
export const MAINNET_POOLS: KnownPool[] = (() => {
  try {
    const v = JSON.parse(process.env.NEXT_PUBLIC_MAINNET_POOLS || "[]");
    return Array.isArray(v) ? (v as KnownPool[]) : [];
  } catch {
    return [];
  }
})();
/** Largest eth_getLogs block range per request: public X Layer RPC limit. Local anvil has no limit. */
export const MAINNET_LOG_RANGE = 100n;

/** Mainnet hook address: unset until a mainnet deployment is explicitly approved and performed. */
export const MAINNET_HOOK: Address | undefined = (process.env.NEXT_PUBLIC_MAINNET_HOOK as Address | undefined) || undefined;

export function explorerAddress(net: Network, a: string): string | undefined {
  return net.isLocal ? undefined : `${xlayer.blockExplorers.default.url}/address/${a}`;
}
export function explorerTx(net: Network, h: string): string | undefined {
  return net.isLocal ? undefined : `${xlayer.blockExplorers.default.url}/tx/${h}`;
}

export interface LocalDeployment {
  warning: string;
  chainId: number;
  forkBlock: number;
  hook: Address;
  hookSalt: string;
  token0: Address;
  token1: Address;
  swapRouter: Address;
  liquidityRouter: Address;
  bem: Address;
  devAccount: Address;
}

export async function loadLocalDeployment(): Promise<LocalDeployment | undefined> {
  if (RELEASE_MAINNET) return undefined;
  try {
    const r = await fetch("/deployments/local.json", { cache: "no-store" });
    if (!r.ok) return undefined;
    return (await r.json()) as LocalDeployment;
  } catch {
    return undefined;
  }
}
