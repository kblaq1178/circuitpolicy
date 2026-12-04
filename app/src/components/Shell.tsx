"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { WalletProvider, useWallet } from "@/lib/wallet";
import { networkForChainId, RELEASE_MAINNET } from "@/lib/chains";
import { Button, cx } from "./ui";

const NAV = [
  { href: "/studio", label: "Policy Studio", short: "Studio" },
  { href: "/simulate", label: "Simulator", short: "Simulator" },
  { href: "/inspect", label: "Circuit Inspector", short: "Inspector" },
  { href: "/publish", label: "Publish & Bind", short: "Publish" },
  { href: "/explorer", label: "Pools", short: "Pools" },
];

export function Shell({ children }: { children: ReactNode }) {
  return (
    <WalletProvider>
      <NetworkBanner />
      <TopBar />
      <main id="main" className="mx-auto w-full max-w-6xl flex-1 px-4 pb-24 pt-10 sm:px-6">
        {children}
      </main>
      <Footer />
    </WalletProvider>
  );
}

function NetworkBanner() {
  const { network } = useWallet();
  if (!network.isLocal) {
    return (
      <div className="border-b border-rule bg-sunken px-4 py-1.5 text-center text-meta text-ink-2" data-testid="network-banner">
        <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-ink-2 align-middle" aria-hidden />
        Reading live X Layer mainnet. {network.writesEnabled ? "Mainnet transactions are enabled." : "Transactions are disabled on mainnet in this build."}
      </div>
    );
  }
  return (
    <div className="border-b border-amber-line bg-amber-soft px-4 py-1.5 text-center text-meta text-amber" data-testid="network-banner">
      <span className="mr-2 inline-block h-1.5 w-1.5 rounded-full bg-amber align-middle" aria-hidden />
      <strong className="font-semibold tracking-wide">LOCAL FORK</strong> — transactions go to an anvil fork of X Layer on this machine, never to mainnet.
    </div>
  );
}

function TopBar() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  const active = (href: string) => !!path?.startsWith(href);
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setOpen(false);
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [open]);
  return (
    <header className="sticky top-0 z-20 border-b border-rule bg-paper/85 backdrop-blur-md backdrop-saturate-150">
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      {/* Below lg the network/wallet controls take their own row, so the header never overflows a phone screen. */}
      <div className="mx-auto flex max-w-6xl flex-wrap items-center gap-x-6 gap-y-2.5 px-4 py-3 sm:px-6">
        <Link href="/" className="flex items-center gap-2.5 text-[15px] font-semibold tracking-tight text-ink" aria-label="CircuitPolicy home">
          <BrandMark />
          <span>CircuitPolicy</span>
        </Link>
        <nav aria-label="Primary" className="hidden flex-1 items-center gap-0.5 lg:flex">
          {NAV.map((n) => (
            <Link
              key={n.href}
              href={n.href}
              aria-current={active(n.href) ? "page" : undefined}
              className={cx(
                "group relative rounded-md px-3 py-1.5 text-sm transition-colors duration-150",
                active(n.href) ? "text-ink" : "text-ink-3 hover:text-ink",
              )}
            >
              {n.label}
              <span
                aria-hidden
                className={cx(
                  "absolute inset-x-3 -bottom-[13px] h-px origin-left bg-ink transition-transform duration-300 ease-[var(--ease-out)]",
                  active(n.href) ? "scale-x-100" : "scale-x-0 group-hover:scale-x-100 group-hover:bg-ink-3",
                )}
              />
            </Link>
          ))}
        </nav>
        <button
          className="press ml-auto inline-flex min-h-10 items-center gap-2 rounded-md border border-rule-strong bg-raised px-3 py-1.5 text-sm text-ink transition-colors duration-150 hover:border-ink-3 lg:hidden"
          aria-expanded={open}
          aria-controls="mobile-nav"
          onClick={() => setOpen(!open)}
        >
          <svg width="14" height="14" viewBox="0 0 14 14" aria-hidden className="text-ink-2">
            {open ? (
              <path d="M3 3l8 8M11 3l-8 8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            ) : (
              <path d="M2 4h10M2 7h10M2 10h10" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
            )}
          </svg>
          Menu
        </button>
        <div className="flex w-full min-w-0 flex-wrap items-center justify-between gap-2 sm:justify-end lg:ml-auto lg:w-auto">
          <NetworkSelect />
          <WalletControl />
        </div>
      </div>
      {open && (
        <nav id="mobile-nav" aria-label="Primary mobile" className="menu-in border-t border-rule bg-paper px-4 pb-3 pt-2 lg:hidden">
          <ul className="grid grid-cols-1 gap-0.5 sm:grid-cols-2">
            {NAV.map((n) => (
              <li key={n.href}>
                <Link
                  href={n.href}
                  aria-current={active(n.href) ? "page" : undefined}
                  onClick={() => setOpen(false)}
                  className={cx(
                    "flex min-h-11 items-center gap-3 rounded-md px-3 text-sm",
                    active(n.href) ? "bg-raised text-ink" : "text-ink-2 hover:bg-raised hover:text-ink",
                  )}
                >
                  <span aria-hidden className={cx("h-1.5 w-1.5 rounded-full", active(n.href) ? "bg-ink" : "bg-rule-strong")} />
                  {n.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
    </header>
  );
}

/** A NAND gate drawn as the brand mark: two input pins, the gate body, and the inverting bubble on the output. */
export function BrandMark({ size = 26 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 26 26" aria-hidden="true" className="shrink-0">
      <rect x="0.5" y="0.5" width="25" height="25" rx="6" fill="var(--ink)" />
      <path d="M3.5 9.5h4M3.5 16.5h4" stroke="var(--paper)" strokeWidth="1.6" strokeLinecap="round" />
      <path d="M7.5 6.5h5.5a6.5 6.5 0 0 1 0 13H7.5z" fill="none" stroke="var(--paper)" strokeWidth="1.8" strokeLinejoin="round" />
      <circle cx="21" cy="13" r="1.8" fill="none" stroke="var(--paper)" strokeWidth="1.5" />
    </svg>
  );
}

function NetworkSelect() {
  const { network, setNetworkKey } = useWallet();
  return (
    <label className="relative flex items-center">
      <span className="sr-only">Network</span>
      <span
        aria-hidden
        className={cx("pointer-events-none absolute left-2.5 h-2 w-2 rounded-full", network.isLocal ? "bg-amber" : "bg-ink-2")}
      />
      <select
        data-testid="network-select"
        value={network.key}
        onChange={(e) => setNetworkKey(e.target.value as "local" | "mainnet")}
        className="min-h-9 cursor-pointer rounded-md border border-rule-strong bg-raised py-1.5 pl-7 pr-2 text-sm text-ink hover:border-ink-3"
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
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!menu) return;
    const close = (e: MouseEvent | KeyboardEvent) => {
      if (e instanceof KeyboardEvent ? e.key === "Escape" : !ref.current?.contains(e.target as Node)) setMenu(false);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => {
      document.removeEventListener("mousedown", close);
      document.removeEventListener("keydown", close);
    };
  }, [menu]);

  if (w.account) {
    const wrongNet = w.walletChainId !== w.network.chain.id;
    const walletNet = networkForChainId(w.walletChainId);
    return (
      <div className="relative flex items-center gap-2">
        {wrongNet && (
          <Button variant="danger" onClick={w.switchNetwork} data-testid="switch-network">
            Switch to {w.network.label}
          </Button>
        )}
        <button
          onClick={w.disconnect}
          className="group inline-flex min-h-9 items-center gap-2 rounded-md border border-rule-strong bg-raised px-2.5 py-1.5 font-mono text-xs text-ink hover:border-ink-3"
          title="Disconnect"
          data-testid="wallet-account"
        >
          <span aria-hidden className={cx("h-2 w-2 rounded-full", wrongNet ? "bg-reject" : "bg-pass")} />
          {w.kind === "localDev" ? "anvil#0 " : ""}
          {w.account.slice(0, 6)}…{w.account.slice(-4)}
          <span className="text-ink-3">{walletNet?.isLocal ? "local" : w.walletChainId === 196 ? "X Layer" : `chain ${w.walletChainId}`}</span>
          <span className="sr-only">(click to disconnect)</span>
        </button>
        {w.error && <p role="alert" className="absolute right-0 top-11 z-30 w-[min(18rem,calc(100vw-2rem))] rounded-md border border-reject-line bg-reject-soft p-2 text-xs text-reject">{w.error}</p>}
      </div>
    );
  }
  return (
    <div className="relative" ref={ref}>
      <Button
        onClick={() => {
          w.clearError();
          setMenu(!menu);
        }}
        aria-expanded={menu}
        aria-haspopup="menu"
        data-testid="connect"
      >
        Connect
      </Button>
      {menu && (
        <div className="menu-in absolute right-0 top-11 z-30 w-[min(18rem,calc(100vw-2rem))] rounded-lg border border-rule-strong bg-surface p-1.5 shadow-[0_18px_40px_-12px_rgba(0,0,0,0.8)]" role="menu">
          {w.browserWallets.length ? (
            w.browserWallets.map((bw, i) => (
              <button
                key={bw.id}
                role="menuitem"
                className="flex w-full items-center gap-3 rounded-md px-3 py-2.5 text-left text-sm hover:bg-raised"
                data-testid={i === 0 ? "connect-injected" : `connect-wallet-${i}`}
                data-wallet={bw.rdns ?? bw.name}
                onClick={() => {
                  setMenu(false);
                  w.connect("injected", bw.id);
                }}
              >
                {/* EIP-6963 icons are data URIs supplied by the wallet itself */}
                {/* eslint-disable-next-line @next/next/no-img-element */}
                {bw.icon && <img src={bw.icon} alt="" width={20} height={20} className="h-5 w-5 shrink-0 rounded" />}
                <span className="min-w-0">
                  <span className="font-medium text-ink">{bw.name}</span>
                  <span className="block text-xs text-ink-3">{bw.id === "injected" ? "Any EIP-1193 wallet (OKX Wallet, MetaMask…)" : "Browser wallet"}</span>
                </span>
              </button>
            ))
          ) : (
            <button role="menuitem" className="w-full rounded-md px-3 py-2.5 text-left text-sm disabled:opacity-50" disabled data-testid="connect-injected">
              <span className="font-medium text-ink">Browser wallet</span>
              <span className="block text-xs text-ink-3">No browser wallet detected</span>
            </button>
          )}
          {!RELEASE_MAINNET && (
          <button
            role="menuitem"
            data-testid="connect-local"
            className="w-full rounded-md px-3 py-2.5 text-left text-sm hover:bg-raised disabled:opacity-50"
            disabled={!w.local}
            onClick={() => {
              setMenu(false);
              w.connect("localDev");
            }}
          >
            <span className="font-medium text-ink">Local fork test account</span>
            <span className="block text-xs text-ink-3">{w.local ? "anvil's public unlocked account #0 — local fork only" : "Start scripts\\local-fork.ps1 first"}</span>
          </button>
          )}
        </div>
      )}
      {w.error && <p role="alert" className="absolute right-0 top-11 z-30 w-[min(18rem,calc(100vw-2rem))] rounded-md border border-reject-line bg-reject-soft p-2 text-xs text-reject">{w.error}</p>}
    </div>
  );
}

function Footer() {
  return (
    <footer className="border-t border-rule">
      <div className="mx-auto grid max-w-6xl grid-cols-1 gap-6 px-4 py-8 text-xs text-ink-3 sm:px-6 md:grid-cols-[1fr_auto]">
        <div className="space-y-1.5">
          <p className="flex items-center gap-2 text-sm font-semibold text-ink">
            <BrandMark size={18} /> CircuitPolicy
          </p>
          <p>CircuitPolicy is unaudited research software. No production security is claimed. Measured results come from a local X Layer fork unless explicitly marked live.</p>
          <p>Uses TapeOut circuits on X Layer and the Uniswap v4 PoolManager. Not affiliated with OKX, TapeOut or Uniswap Labs.</p>
        </div>
        <nav aria-label="Footer" className="flex flex-wrap gap-x-5 gap-y-2 md:justify-end md:pt-0.5">
          {NAV.map((n) => (
            <Link key={n.href} href={n.href} className="hover:text-ink">
              {n.short}
            </Link>
          ))}
        </nav>
      </div>
    </footer>
  );
}
