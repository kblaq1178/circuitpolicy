"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createWalletClient, custom, http, numberToHex, type Address, type EIP1193Provider, type WalletClient } from "viem";
import { NETWORKS, networkForChainId, RELEASE_MAINNET, type Network, type NetworkKey } from "./chains";
import { loadLocalDeployment, type LocalDeployment } from "./chains";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export type WalletKind = "injected" | "localDev";

export interface WalletState {
  /** network the app reads from (independent of the wallet) */
  network: Network;
  setNetworkKey: (k: NetworkKey) => void;
  kind?: WalletKind;
  account?: Address;
  walletChainId?: number;
  /** true when the wallet is connected AND on the app's network */
  ready: boolean;
  hasInjected: boolean;
  connect: (kind: WalletKind) => Promise<void>;
  disconnect: () => void;
  switchNetwork: () => Promise<void>;
  walletClient?: WalletClient;
  local?: LocalDeployment;
  error?: string;
}

const Ctx = createContext<WalletState | null>(null);

export function WalletProvider({ children }: { children: ReactNode }) {
  const [networkKey, setNetworkKeyRaw] = useState<NetworkKey>(RELEASE_MAINNET ? "mainnet" : "local");
  const setNetworkKey = useCallback((k: NetworkKey) => setNetworkKeyRaw(RELEASE_MAINNET ? "mainnet" : k), []);
  const [kind, setKind] = useState<WalletKind>();
  const [account, setAccount] = useState<Address>();
  const [walletChainId, setWalletChainId] = useState<number>();
  const [local, setLocal] = useState<LocalDeployment>();
  const [error, setError] = useState<string>();
  const [hasInjected, setHasInjected] = useState(false);
  const network = NETWORKS[networkKey];

  useEffect(() => {
    setHasInjected(typeof window !== "undefined" && !!window.ethereum);
    loadLocalDeployment().then(setLocal);
    const saved = window.localStorage.getItem("cp.network");
    if (saved === "mainnet" || saved === "local") setNetworkKey(saved);
  }, []);

  useEffect(() => {
    window.localStorage.setItem("cp.network", networkKey);
  }, [networkKey]);

  useEffect(() => {
    const eth = window.ethereum;
    if (kind !== "injected" || !eth) return;
    const onAcc = (a: unknown) => setAccount((a as Address[])[0]);
    const onChain = (c: unknown) => setWalletChainId(Number(c));
    eth.on?.("accountsChanged", onAcc as never);
    eth.on?.("chainChanged", onChain as never);
    return () => {
      eth.removeListener?.("accountsChanged", onAcc as never);
      eth.removeListener?.("chainChanged", onChain as never);
    };
  }, [kind]);

  const connect = useCallback(
    async (k: WalletKind) => {
      setError(undefined);
      try {
        if (k === "localDev") {
          // anvil's public test account 0 is UNLOCKED on the local node: the node signs, no key in the app
          if (!local) throw new Error("Local fork deployment not found. Run scripts\\local-fork.ps1 first.");
          setNetworkKey("local");
          setKind("localDev");
          setAccount(local.devAccount);
          setWalletChainId(NETWORKS.local.chain.id);
          return;
        }
        const eth = window.ethereum;
        if (!eth) throw new Error("No browser wallet found.");
        const accs = (await eth.request({ method: "eth_requestAccounts" })) as Address[];
        const cid = Number(await eth.request({ method: "eth_chainId" }));
        setKind("injected");
        setAccount(accs[0]);
        setWalletChainId(cid);
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
      }
    },
    [local],
  );

  const disconnect = useCallback(() => {
    setKind(undefined);
    setAccount(undefined);
    setWalletChainId(undefined);
  }, []);

  const switchNetwork = useCallback(async () => {
    setError(undefined);
    const eth = window.ethereum;
    if (kind !== "injected" || !eth) return;
    const chain = network.chain;
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId: numberToHex(chain.id) }] });
    } catch (e) {
      const code = (e as { code?: number }).code;
      if (code !== 4902) {
        setError(e instanceof Error ? e.message : String(e));
        return;
      }
      await eth.request({
        method: "wallet_addEthereumChain",
        params: [
          {
            chainId: numberToHex(chain.id),
            chainName: chain.name,
            nativeCurrency: chain.nativeCurrency,
            rpcUrls: [...chain.rpcUrls.default.http],
            blockExplorerUrls: chain.blockExplorers ? [chain.blockExplorers.default.url] : undefined,
          },
        ],
      });
    }
    setWalletChainId(Number(await eth.request({ method: "eth_chainId" })));
  }, [kind, network]);

  const walletClient = useMemo(() => {
    if (!account || !kind) return undefined;
    if (kind === "localDev") {
      // Sends are NEVER retried (a retried eth_sendTransaction after a timeout could broadcast twice); the fork can be
      // slow on cold state, so the single attempt gets a generous bound instead.
      return createWalletClient({ account, chain: NETWORKS.local.chain, transport: http(NETWORKS.local.chain.rpcUrls.default.http[0], { retryCount: 0, timeout: 60_000 }) });
    }
    if (!window.ethereum) return undefined;
    const chain = networkForChainId(walletChainId)?.chain;
    return createWalletClient({ account, chain, transport: custom(window.ethereum) });
  }, [account, kind, walletChainId]);

  const ready = !!account && walletChainId === network.chain.id;

  const value: WalletState = {
    network,
    setNetworkKey: (k) => {
      setNetworkKey(k);
      if (kind === "localDev" && k !== "local") disconnect();
    },
    kind,
    account,
    walletChainId,
    ready,
    hasInjected,
    connect,
    disconnect,
    switchNetwork,
    walletClient,
    local,
    error,
  };
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useWallet(): WalletState {
  const v = useContext(Ctx);
  if (!v) throw new Error("useWallet outside WalletProvider");
  return v;
}

/** The hook address for the current network (local deployment file, or the approved mainnet address). */
export function useHookAddress(): Address | undefined {
  const { network, local } = useWallet();
  if (network.isLocal) return local?.hook;
  return (process.env.NEXT_PUBLIC_MAINNET_HOOK as Address | undefined) || undefined;
}
