"use client";

import { useMemo, useState } from "react";
import { launchGuard } from "@/lib/compiler";
import { simulate } from "@/lib/netlist";
import { encodeInput, explain } from "@/lib/policy";
import { CircuitDiagram } from "./CircuitDiagram";
import { Badge, Decision, cx } from "./ui";

/** Interactive preview: the real Launch Guard circuit (100 → 5,000 units after 15 min), simulated in the browser. */
export function LandingCircuit() {
  const c = useMemo(() => launchGuard(100, 15, 5000), []);
  const [size, setSize] = useState(500);
  const [mins, setMins] = useState(3);
  const sim = simulate(c.netlist, c.nIn, 1, encodeInput(size, true, true, mins, 5));
  const ref = explain({ template: "launchGuard", kEarly: 100, tMin: 15, kLate: 5000 }, size, { zeroForOne: true, exactInput: true, minutesSinceCreation: mins });
  const allow = sim.outputs[0];
  return (
    <div className="min-w-0 rounded-2xl border border-rule bg-surface p-4 shadow-2xl shadow-black/40 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <div>
          <p className="font-mono text-[11px] uppercase tracking-[0.14em] text-ink-3">Try the policy</p>
          <p className="mt-1 text-sm font-semibold text-ink">Launch Guard · ≤ 100 units for 15 min, then ≤ 5,000</p>
        </div>
        <Badge tone="local">in your browser</Badge>
      </div>

      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Slider label="Swap size" unit="units" value={size} min={0} max={6000} step={50} onChange={setSize} id="demo-size" />
        <Slider label="Minutes since pool creation" unit="min" value={mins} min={0} max={30} step={1} onChange={setMins} id="demo-mins" />
      </div>

      <div className="mt-4" aria-live="polite">
        <Decision allow={allow} title={allow ? "Swap allowed" : "Swap rejected"} detail={allow ? "The circuit outputs 1; the hook lets the swap through." : "The circuit outputs 0; the hook reverts the swap."} />
      </div>

      <ul className="mt-3 grid grid-cols-1 gap-1.5 text-[13px]" aria-label="Conditions">
        {ref.checks.map((k) => (
          <li key={k.label} className="flex items-center gap-2">
            <span aria-hidden className={cx("font-mono", k.pass ? "text-signal" : "text-reject")}>{k.pass ? "✓" : "✕"}</span>
            <span className="sr-only">{k.pass ? "met:" : "not met:"}</span>
            <span className={k.pass ? "text-ink" : "text-ink-3"}>{k.label}</span>
          </li>
        ))}
        <li className="pl-5 text-xs text-ink-3">Allowed if the first condition holds, or both of the last two.</li>
      </ul>

      <div className="mt-4">
        <CircuitDiagram netlist={c.netlist} nIn={c.nIn} values={sim.values} height={260} />
      </div>
      <p className="mt-3 text-xs text-ink-3">
        A local simulation of the actual {c.gates}-gate netlist the compiler publishes.{" "}
        {ref.allow === allow ? "Agrees with the reference rule." : "MISMATCH with the reference rule."}
      </p>
    </div>
  );
}

function Slider({ label, unit, value, min, max, step, onChange, id }: { label: string; unit: string; value: number; min: number; max: number; step: number; onChange: (n: number) => void; id: string }) {
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <label htmlFor={id} className="flex items-baseline justify-between gap-2 text-xs text-ink-3">
        {label}
        <span className="num font-mono text-sm text-ink">
          {value.toLocaleString()} <span className="text-ink-3">{unit}</span>
        </span>
      </label>
      <input id={id} type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(Number(e.target.value))} className="w-full" />
    </div>
  );
}
