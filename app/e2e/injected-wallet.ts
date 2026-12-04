import type { Page } from "@playwright/test";

/**
 * A minimal EIP-1193 browser wallet for the LOCAL fork only, injected as window.ethereum before the app loads.
 * It exercises the app's real injected-wallet path (viem custom(window.ethereum), eth_requestAccounts,
 * eth_chainId, wallet_switchEthereumChain, eth_sendTransaction). Transactions are SIGNED: eth_signTransaction
 * on anvil (which holds its public test key #0; no key is in this source) produces a raw signed tx, which is
 * broadcast with eth_sendRawTransaction, exactly like a real wallet does. Every request is recorded in
 * window.__wallet for the evidence log.
 *
 * Not a substitute for a human run with MetaMask/Rabby/OKX Wallet: there is no user confirmation dialog here.
 */
export async function injectForkWallet(page: Page, rpcUrl = "http://127.0.0.1:8545", account = "0xf39Fd6e51aad88F6F4ce6aB8827279cffFb92266") {
  await page.addInitScript(
    ({ rpcUrl, account }) => {
      type Listener = (...a: unknown[]) => void;
      const listeners: Record<string, Listener[]> = {};
      const log: { method: string; at: number; result?: unknown; error?: string }[] = [];
      let id = 0;
      const rpc = async (method: string, params: unknown[] = []) => {
        const r = await fetch(rpcUrl, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++id, method, params }) });
        const j = await r.json();
        if (j.error) throw Object.assign(new Error(j.error.message), { code: j.error.code, data: j.error.data });
        return j.result;
      };
      const provider = {
        isForkTestWallet: true,
        async request({ method, params = [] }: { method: string; params?: unknown[] }) {
          const entry: (typeof log)[number] = { method, at: Date.now() };
          log.push(entry);
          try {
            let result: unknown;
            switch (method) {
              case "eth_requestAccounts":
              case "eth_accounts":
                result = [account];
                break;
              case "eth_chainId":
                result = "0x7a69";
                break;
              case "wallet_switchEthereumChain":
              case "wallet_addEthereumChain":
                result = null;
                break;
              case "eth_sendTransaction": {
                const tx = { ...(params[0] as Record<string, unknown>) };
                if (String(tx.from).toLowerCase() !== account.toLowerCase()) throw Object.assign(new Error("unknown account"), { code: 4100 });
                const raw = await rpc("eth_signTransaction", [tx]);
                result = await rpc("eth_sendRawTransaction", [raw]);
                break;
              }
              default:
                result = await rpc(method, params);
            }
            entry.result = method === "eth_sendTransaction" ? result : undefined;
            return result;
          } catch (e) {
            entry.error = (e as Error).message;
            throw e;
          }
        },
        on(ev: string, f: Listener) {
          (listeners[ev] ||= []).push(f);
        },
        removeListener(ev: string, f: Listener) {
          listeners[ev] = (listeners[ev] || []).filter((x) => x !== f);
        },
      };
      (window as unknown as { ethereum: unknown; __wallet: unknown }).ethereum = provider;
      (window as unknown as { __wallet: unknown }).__wallet = log;
    },
    { rpcUrl, account },
  );
}

/** Hashes of transactions the injected wallet signed and broadcast so far. */
export async function walletSent(page: Page): Promise<string[]> {
  return page.evaluate(() =>
    ((window as unknown as { __wallet: { method: string; result?: string }[] }).__wallet || []).filter((e) => e.method === "eth_sendTransaction" && e.result).map((e) => e.result!),
  );
}
