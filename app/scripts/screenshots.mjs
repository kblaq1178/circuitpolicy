// Captures full-page screenshots of every major page at several widths (local review server, local fork).
// Usage: node scripts/screenshots.mjs <outDir> [baseUrl]
import { chromium } from "@playwright/test";
import { mkdirSync } from "node:fs";
import { join } from "node:path";

const out = process.argv[2] ?? "../docs/screenshots/after";
const base = process.argv[3] ?? "http://localhost:3000";
const POOL = "0x97b2be80358861b0942d969da5b9ab7e4d07a92d9164b4f5cd371360291b8363";
const pages = [
  ["landing", "/"],
  ["studio", "/studio"],
  ["simulate", "/simulate"],
  ["inspect", "/inspect"],
  ["publish", "/publish"],
  ["pools", "/explorer"],
  ["pool-detail", `/explorer?pool=${POOL}`],
];
const widths = (process.env.WIDTHS ?? "1440,390").split(",").map(Number);
mkdirSync(out, { recursive: true });

const browser = await chromium.launch();
for (const w of widths) {
  const ctx = await browser.newContext({ viewport: { width: w, height: 900 }, deviceScaleFactor: 1 });
  const page = await ctx.newPage();
  for (const [name, path] of pages) {
    await page.goto(base + path, { waitUntil: "networkidle", timeout: 60_000 });
    await page.waitForTimeout(name.startsWith("pool") ? 2500 : 600);
    // scroll through once so one-shot scroll reveals have fired, as they would for a reader
    await page.evaluate(async () => {
      for (let y = 0; y < document.body.scrollHeight; y += Math.round(innerHeight * 0.6)) {
        scrollTo(0, y);
        await new Promise((r) => setTimeout(r, 60));
      }
      scrollTo(0, 0);
    });
    await page.waitForTimeout(900);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
    await page.screenshot({ path: join(out, `${name}-${w}.png`), fullPage: true });
    console.log(`${name} @${w}: ${overflow > 0 ? `HORIZONTAL OVERFLOW ${overflow}px` : "ok"}`);
  }
  await ctx.close();
}
await browser.close();
