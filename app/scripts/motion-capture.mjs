// Frame capture of CircuitPolicy motion at 10x slow-down (CDP Animation.setPlaybackRate), normal and reduced motion.
// usage (from the repo root, app server on :3000): node app/scripts/motion-capture.mjs app <output-dir>
import { createRequire } from "node:module";
import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
const [appDir, outRoot] = process.argv.slice(2);
const { chromium } = createRequire(join(appDir, "package.json"))("@playwright/test");
const BASE = "http://localhost:3000/";
const RATE = 0.1;
const TIMES = [0, 40, 90, 150, 220, 320, 450, 600, 900]; // virtual ms after the action

const scenarios = {
  // verdict flip + circuit propagation: minutes 3 -> 20 turns a 500-unit swap from rejected to allowed
  verdict: {
    setup: async (p) => {
      const card = p.locator("main section > div.rounded-2xl").first();
      await card.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 70));
      await p.waitForTimeout(400);
      return card;
    },
    act: async (p) => p.locator("#demo-mins").fill("20"),
  },
  // the reverse: allowed -> rejected
  "verdict-back": {
    setup: async (p) => {
      const card = p.locator("main section > div.rounded-2xl").first();
      await card.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 70));
      await p.locator("#demo-mins").fill("20");
      await p.waitForTimeout(1200);
      return card;
    },
    act: async (p) => p.locator("#demo-mins").fill("3"),
  },
  // interruption: allow at t=0, back to reject at virtual 200ms (mid-propagation); only the latest result may land
  interrupt: {
    setup: async (p) => {
      const card = p.locator("main section > div.rounded-2xl").first();
      await card.evaluate((el) => window.scrollTo(0, el.getBoundingClientRect().top + scrollY - 70));
      await p.waitForTimeout(400);
      return card;
    },
    act: async (p) => {
      await p.locator("#demo-mins").fill("20");
      setTimeout(() => p.locator("#demo-mins").fill("3").catch(() => {}), 200 / RATE);
    },
  },
  // scroll reveal of the templates section (trace heading, rise paragraph, list stagger)
  reveal: {
    setup: async (p) => {
      await p.evaluate(() => {
        const t = document.getElementById("templates").parentElement;
        window.scrollTo(0, t.getBoundingClientRect().top + scrollY - innerHeight + 20);
      });
      await p.waitForTimeout(600);
      return null;
    },
    act: async (p) => p.evaluate(() => window.scrollBy(0, 520)),
  },
};

const browser = await chromium.launch();
const report = {};
for (const reduced of [false, true]) {
  for (const [name, sc] of Object.entries(scenarios)) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: reduced ? "reduce" : "no-preference" });
    const p = await ctx.newPage();
    await p.goto(BASE, { waitUntil: "networkidle" });
    await p.waitForTimeout(500);
    const region = await sc.setup(p);
    const clip = region ? await region.boundingBox() : { x: 0, y: 0, width: 1440, height: 900 };
    const cdp = await ctx.newCDPSession(p);
    await cdp.send("Animation.enable");
    await cdp.send("Animation.setPlaybackRate", { playbackRate: RATE });
    const dir = join(outRoot, `${name}-${reduced ? "reduced" : "normal"}`);
    mkdirSync(dir, { recursive: true });
    await p.screenshot({ path: join(dir, "frame-before.png"), clip });
    const t0 = Date.now();
    await sc.act(p);
    const frames = [];
    for (const t of TIMES) {
      const wait = t0 + t / RATE - Date.now();
      if (wait > 0) await p.waitForTimeout(wait);
      const real = (Date.now() - t0) * RATE;
      const f = `frame-${String(t).padStart(4, "0")}.png`;
      await p.screenshot({ path: join(dir, f), clip, animations: "allow" });
      frames.push({ file: f, virtualMs: Math.round(real) });
    }
    const running = await p.evaluate(() =>
      document.getAnimations().map((a) => {
        const t = a.effect?.getTiming?.() ?? {};
        return { type: a.constructor.name, prop: a.transitionProperty ?? a.animationName, duration: t.duration, delay: t.delay, easing: t.easing };
      }),
    );
    report[`${name}-${reduced ? "reduced" : "normal"}`] = { rate: RATE, frames, animationsStillRegistered: running.slice(0, 20), total: running.length };
    writeFileSync(join(dir, "report.json"), JSON.stringify(report[`${name}-${reduced ? "reduced" : "normal"}`], null, 2));
    await ctx.close();
  }
}
await browser.close();
console.log(JSON.stringify(Object.fromEntries(Object.entries(report).map(([k, v]) => [k, v.frames.map((f) => f.virtualMs)]))));
