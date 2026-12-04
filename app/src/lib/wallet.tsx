"use client";

import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from "react";
import { createWalletClient, custom, http, numberToHex, type Address, type EIP1193Provider, type WalletClient } from "viem";
import { NETWORKS, networkForChainId, RELEASE_MAINNET, type Network, type NetworkKey } from "./chains";
import { loadLocalDeployment, type LocalDeployment } from "./chains";
import { describeWalletError, isUnknownChainError } from "./walletErrors";

declare global {
  interface Window {
    ethereum?: EIP1193Provider;
  }
}

export type WalletKind = "injected" | "localDev";

/** A browser wallet found through EIP-6963 announcements, or the legacy `window.ethereum` (id "injected"). */
export interface BrowserWallet {
  id: string;
  name: string;
  icon?: string;
  rdns?: string;
  provider: EIP1193Provider;
}

interface Eip6963Detail {
  info: { uuid: string; name: string; icon?: string; rdns?: string };
  provider: EIP1193Provider;
}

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
  /** Browser wallets detected on this page (EIP-6963), or the legacy window.ethereum when none announce. */
  browserWallets: BrowserWallet[];
  /** Name of the connected browser wallet, when known. */
  walletName?: string;
  connect: (kind: WalletKind, walletId?: string) => Promise<void>;
  disconnect: () => void;
  switchNetwork: () => Promise<void>;
  walletClient?: WalletClient;
  local?: LocalDeployment;
  error?: string;
  clearError: () => void;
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
  const [announced, setAnnounced] = useState<BrowserWallet[]>([]);
  const [legacy, setLegacy] = useState<EIP1193Provider>();
  const [active, setActive] = useState<BrowserWallet>();
  const network = NETWORKS[networkKey];

  // Wallet discovery. EIP-6963 lets every installed wallet announce itself, so several extensions do not fight over
  // window.ethereum; the legacy object is the fallback and is re-checked after load, since some wallets inject late.
  useEffect(() => {
    const onAnnounce = (ev: Event) => {
      const d = (ev as CustomEvent<Eip6963Detail>).detail;
      if (!d?.info?.uuid || typeof d.provider?.request !== "function") return;
      setAnnounced((ws) => (ws.some((w) => w.id === d.info.uuid) ? ws : [...ws, { id: d.info.uuid, name: d.info.name || "Browser wallet", icon: d.info.icon, rdns: d.info.rdns, provider: d.provider }]));
    };
    const checkLegacy = () => setLegacy(window.ethereum && typeof window.ethereum.request === "function" ? window.ethereum : undefined);
    window.addEventListener("eip6963:announceProvider", onAnnounce);
    window.dispatchEvent(new Event("eip6963:requestProvider"));
    checkLegacy();
    window.addEventListener("ethereum#initialized", checkLegacy, { once: true });
    const late = window.setTimeout(checkLegacy, 1500);
    return () => {
      window.removeEventListener("eip6963:announceProvider", onAnnounce);
      window.removeEventListener("ethereum#initialized", checkLegacy);
      window.clearTimeout(late);
    };
  }, []);

  const browserWallets = useMemo<BrowserWallet[]>(
    () => (announced.length ? announced : legacy ? [{ id: "injected", name: "Browser wallet", provider: legacy }] : []),
    [announced, legacy],
  );
  const hasInjected = browserWallets.length > 0;

  useEffect(() => {
    loadLocalDeployment().then(setLocal);
    const saved = window.localStorage.getItem("cp.network");
    if (saved === "mainnet" || saved === "local") setNetworkKey(saved);
  }, []);

  useEffect(() => {
    window.localStorage.setItem("cp.network", networkKey);
  }, [networkKey]);

  const disconnect = useCallback(() => {
    setKind(undefined);
    setAccount(undefined);
    setWalletChainId(undefined);
    setActive(undefined);
  }, []);

  useEffect(() => {
    const eth = active?.provider;
    if (kind !== "injected" || !eth) return;
    // An empty account list means the wallet locked or revoked this site: treat it as a disconnect.
    const onAcc = (a: unknown) => {
      const first = Array.isArray(a) ? (a[0] as Address | undefined) : undefined;
      if (first) setAccount(first);
      else disconnect();
    };
    const onChain = (c: unknown) => setWalletChainId(Number(c));
    eth.on?.("accountsChanged", onAcc as never);
    eth.on?.("chainChanged", onChain as never);
    eth.on?.("disconnect", disconnect as never);
    return () => {
      eth.removeListener?.("accountsChanged", onAcc as never);
      eth.removeListener?.("chainChanged", onChain as never);
      eth.removeListener?.("disconnect", disconnect as never);
    };
  }, [kind, active, disconnect]);

  const connect = useCallback(
    async (k: WalletKind, walletId?: string) => {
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
        const wallet = browserWallets.find((w) => w.id === walletId) ?? browserWallets[0];
        if (!wallet) {
          setError("No browser wallet found. Install or enable a wallet extension (OKX Wallet, MetaMask…), then reload the page.");
          return;
        }
        let accs: unknown;
        try {
          accs = await wallet.provider.request({ method: "eth_requestAccounts" });
        } catch (e) {
          setError(describeWalletError(e, "connect"));
          return;
        }
        const first = Array.isArray(accs) ? (accs[0] as Address | undefined) : undefined;
        if (!first) {
          setError(`${wallet.name} returned no account. Unlock the wallet, make sure it has an account, then try again.`);
          return;
        }
        let cid: number;
        try {
          cid = Number(await wallet.provider.request({ method: "eth_chainId" }));
        } catch (e) {
          setError(describeWalletError(e, "connect"));
          return;
        }
        setActive(wallet);
        setKind("injected");
        setAccount(first);
        setWalletChainId(cid);
      } catch (e) {
        setError(describeWalletError(e, "connect"));
      }
    },
    [local, browserWallets],
  );

  const switchNetwork = useCallback(async () => {
    setError(undefined);
    const eth = active?.provider;
    if (kind !== "injected" || !eth) return;
    const chain = network.chain;
    const chainId = numberToHex(chain.id);
    try {
      await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
    } catch (e) {
      if (!isUnknownChainError(e)) {
        setError(describeWalletError(e, "switch"));
        return;
      }
      // The wallet does not know the chain yet: add it (EIP-3085), then switch, since not every wallet switches on add.
      try {
        await eth.request({
          method: "wallet_addEthereumChain",
          params: [
            {
              chainId,
              chainName: chain.name,
              nativeCurrency: chain.nativeCurrency,
              rpcUrls: [...chain.rpcUrls.default.http],
              blockExplorerUrls: chain.blockExplorers ? [chain.blockExplorers.default.url] : undefined,
            },
          ],
        });
        await eth.request({ method: "wallet_switchEthereumChain", params: [{ chainId }] });
      } catch (e2) {
        setError(describeWalletError(e2, "add"));
        return;
      }
    }
    try {
      setWalletChainId(Number(await eth.request({ method: "eth_chainId" })));
    } catch (e) {
      setError(describeWalletError(e, "switch"));
    }
  }, [kind, network, active]);

  const walletClient = useMemo(() => {
    if (!account || !kind) return undefined;
    if (kind === "localDev") {
      // Sends are NEVER retried (a retried eth_sendTransaction after a timeout could broadcast twice); the fork can be
      // slow on cold state, so the single attempt gets a generous bound instead.
      return createWalletClient({ account, chain: NETWORKS.local.chain, transport: http(NETWORKS.local.chain.rpcUrls.default.http[0], { retryCount: 0, timeout: 60_000 }) });
    }
    if (!active) return undefined;
    const chain = networkForChainId(walletChainId)?.chain;
    return createWalletClient({ account, chain, transport: custom(active.provider) });
  }, [account, kind, walletChainId, active]);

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
    browserWallets,
    walletName: kind === "injected" ? active?.name : undefined,
    connect,
    disconnect,
    switchNetwork,
    walletClient,
    local,
    error,
    clearError: () => setError(undefined),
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
