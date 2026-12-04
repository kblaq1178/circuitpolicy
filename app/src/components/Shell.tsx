"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { WalletProvider, useWallet } from "@/lib/wallet";
import { networkForChainId, RELEASE_MAINNET } from "@/lib/chains";
import { Button, cx } from "./ui";

const NAV = [
  { href: "/studio", label: "Policy Studio" },
  { href: "/simulate", label: "Simulator" },
  { href: "/inspect", label: "Circuit Inspector" },
  { href: "/publish", label: "Publish & Bind" },
  { href: "/explorer", label: "Pools" },
];

export function Shell({ children }: { children: ReactNode }) {
  return (
    <WalletProvider>
      <NetworkBanner />
      <TopBar />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-10 sm:px-6">
        {children}
      </main>
      <footer className="border-t border-rule">
        <div className="mx-auto flex max-w-6xl flex-col gap-1 px-4 py-6 text-xs text-ink-3 sm:px-6">
          <p>CircuitPolicy is unaudited research software. No production security is claimed. Measured results come from a local X Layer fork unless explicitly marked live.</p>
          <p>Uses TapeOut circuits on X Layer and the Uniswap v4 PoolManager. Not affiliated with OKX, TapeOut or Uniswap Labs.</p>
        </div>
      </footer>
    </WalletProvider>
  );
}

function NetworkBanner() {
  const { network } = useWallet();
  if (!network.isLocal) {
    return (
      <div className="bg-ink px-4 py-1.5 text-center text-xs text-paper" data-testid="network-banner">
        Reading live X Layer mainnet. {network.writesEnabled ? "Mainnet transactions are enabled." : "Transactions are disabled on mainnet in this build."}
      </div>
    );
  }
  return (
    <div className="bg-amber-soft px-4 py-1.5 text-center text-xs font-medium text-[#5c3d00]" data-testid="network-banner">
      LOCAL FORK — transactions go to an anvil fork of X Layer on this machine, never to mainnet.
    </div>
  );
}

function TopBar() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <header className="sticky top-0 z-20 border-b border-rule bg-paper/95 backdrop-blur">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      {/* Below lg the network/wallet controls wrap onto their own row, so the header never overflows a phone screen. */}
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2 font-semibold tracking-tight text-ink">
          <Logo />
          <span>CircuitPolicy</span>
        </Link>
        <nav aria-label="Primary" className="hidden flex-1 items-center gap-1 lg:flex">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={path?.startsWith(n.href) ? "page" : undefined}
              className={cx(
                "rounded-md px-2.5 py-1.5 text-sm text-ink-2 hover:bg-sunken hover:text-ink",
                path?.startsWith(n.href) && "bg-sunken font-medium text-ink",
              )}
            >
              {n.label}
            </Link>
          ))}
        </nav>
        <button
          className="ml-auto rounded-md border border-rule-strong px-2 py-1.5 text-sm lg:hidden"
          aria-expanded={open}
          aria-controls="mobile-nav"
          onClick={() => setOpen(!open)}
        >
          Menu
        </button>
        <div className="flex w-full min-w-0 flex-wrap items-center justify-end gap-2 lg:ml-auto lg:w-auto">
          <NetworkSelect />
          <WalletControl />
        </div>
      </div>
      {open && (
        <nav id="mobile-nav" aria-label="Primary mobile" className="border-t border-rule px-4 py-2 lg:hidden">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} onClick={() => setOpen(false)} className="block rounded px-2 py-2 text-sm text-ink hover:bg-sunken">
              {n.label}
            </Link>
          ))}
        </nav>
      )}
    </header>
  );
}

function Logo() {
  // two NAND-style half-discs joined: a quiet mark, not a crypto graphic
  return (
    <svg width="22" height="22" viewBox="0 0 22 22" aria-hidden="true">
      <rect x="1" y="1" width="20" height="20" rx="4" fill="var(--ink)" />
      <path d="M6 6h4.5a5 5 0 0 1 0 10H6z" fill="none" stroke="var(--paper)" strokeWidth="1.6" />
      <circle cx="17" cy="11" r="1.6" fill="var(--paper)" />
    </svg>
  );
}

function NetworkSelect() {
  const { network, setNetworkKey } = useWallet();
  return (
    <label className="flex items-center gap-1.5 text-xs text-ink-3">
      <span className="sr-only sm:not-sr-only">Network</span>
      <select
        data-testid="network-select"
        value={network.key}
        onChange={(e) => setNetworkKey(e.target.value as "local" | "mainnet")}
        className="rounded-md border border-rule-strong bg-surface px-2 py-1.5 text-sm text-ink"
      >
        {!RELEASE_MAINNET && <option value="local">Local fork</option>}
        <option value="mainnet">X Layer mainnet</option>
      </select>
    </label>
  );
}

function WalletControl() {
  const w = useWallet();
  const [menu, setMenu] = useState(false);
  if (w.account) {
    const wrongNet = w.walletChainId !== w.network.chain.id;
    return (
      <div className="flex items-center gap-2">
        {wrongNet && (
          <Button variant="secondary" onClick={w.switchNetwork} data-testid="switch-network">
            Switch to {w.network.label}
          </Button>
        )}
        <button
          onClick={w.disconnect}
          className="rounded-md border border-rule-strong bg-surface px-2.5 py-1.5 font-mono text-xs text-ink hover:bg-sunken"
          title="Disconnect"
          data-testid="wallet-account"
        >
          {w.kind === "localDev" ? "anvil#0 " : ""}
          {w.account.slice(0, 6)}…{w.account.slice(-4)}
          <span className="ml-1.5 text-ink-3">{networkForChainId(w.walletChainId)?.isLocal ? "local" : w.walletChainId === 196 ? "X Layer" : `chain ${w.walletChainId}`}</span>
        </button>
      </div>
    );
  }
  return (
    <div className="relative">
      <Button onClick={() => setMenu(!menu)} aria-expanded={menu} data-testid="connect">
        Connect
      </Button>
      {menu && (
        <div className="absolute right-0 top-11 z-30 w-72 rounded-lg border border-rule bg-surface p-2 shadow-lg" role="menu">
          <button
            role="menuitem"
            className="w-full rounded-md px-3 py-2 text-left text-sm hover:bg-sunken disabled:opacity-50"
            disabled={!w.hasInjected}
            data-testid="connect-injected"
            onClick={() => {
              setMenu(false);
              w.connect("injected");
            }}
          >
            <span className="font-medium">Browser wallet</span>
            <span className="block text-xs text-ink-3">{w.hasInjected ? "Any EIP-1193 wallet (OKX Wallet, MetaMask…)" : "No browser wallet detected"}</span>
          </button>
          <button
            role="menuitem"
            data-testid="connect-local"
            className="w-full rounded-md px-3 py-2 text-left text-sm hover:bg-sunken disabled:opacity-50"
            disabled={!w.local}
            onClick={() => {
              setMenu(false);
              w.connect("localDev");
            }}
          >
            <span className="font-medium">Local fork test account</span>
            <span className="block text-xs text-ink-3">{w.local ? "anvil's public unlocked account #0 — local fork only" : "Start scripts\\local-fork.ps1 first"}</span>
          </button>
        </div>
      )}
      {w.error && <p className="absolute right-0 top-11 w-72 rounded bg-reject-soft p-2 text-xs text-reject">{w.error}</p>}
    </div>
  );
}
