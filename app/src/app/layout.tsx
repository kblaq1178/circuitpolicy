import type { Metadata } from "next";
import { IBM_Plex_Mono, IBM_Plex_Sans, Newsreader } from "next/font/google";
import { Shell } from "@/components/Shell";
import "./globals.css";

const sans = IBM_Plex_Sans({ variable: "--font-plex-sans", subsets: ["latin"], weight: ["400", "500", "600", "700"] });
const mono = IBM_Plex_Mono({ variable: "--font-plex-mono", subsets: ["latin"], weight: ["400", "500"] });
const display = Newsreader({ variable: "--font-display-serif", subsets: ["latin"], weight: ["500"] });

export const metadata: Metadata = {
  title: "CircuitPolicy — verifiable trading policies for Uniswap v4 pools on X Layer",
  description:
    "Bind a published TapeOut circuit to a Uniswap v4 pool as its permanent trading policy. Anyone can regenerate the circuit and compare it byte-for-byte with the on-chain netlist.",
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="en" className={`${sans.variable} ${mono.variable} ${display.variable} h-full antialiased`}>
      <body className="flex min-h-full flex-col">
        <Shell>{children}</Shell>
      </body>
    </html>
  );
}
