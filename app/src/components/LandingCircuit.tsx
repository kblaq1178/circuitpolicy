"use client";

import { useMemo, useState } from "react";
import { launchGuard } from "@/lib/compiler";
import { simulate } from "@/lib/netlist";
import { encodeInput, explain } from "@/lib/policy";
import { CircuitDiagram } from "./CircuitDiagram";
import { Verdict } from "./ui";

/** Small interactive preview: the real Launch Guard circuit, simulated locally in the browser. */
export function LandingCircuit() {
  const c = useMemo(() => launchGuard(100, 15, 5000), []);
  const [size, setSize] = useState(500);
  const [mins, setMins] = useState(3);
  const sim = simulate(c.netlist, c.nIn, 1, encodeInput(size, true, true, mins, 5));
  const ref = explain({ template: "launchGuard", kEarly: 100, tMin: 15, kLate: 5000 }, size, { zeroForOne: true, exactInput: true, minutesSinceCreation: mins });
  return (
    <div className="rounded-lg border border-rule bg-surface p-4">
      <div className="mb-3 flex items-center justify-between">
        <p className="text-sm font-semibold">Launch Guard · 100 → 5,000 units after 15 min</p>
        <Verdict allow={sim.outputs[0]} />
      </div>
      <CircuitDiagram netlist={c.netlist} nIn={c.nIn} values={sim.values} height={300} />
      <div className="mt-4 grid grid-cols-2 gap-4 text-sm">
        <label className="flex flex-col gap-1">
          <span className="text-xs text-ink-3">
            Swap size <span className="num text-ink">{size.toLocaleString()}</span> units
          </span>
          <input type="range" min={0} max={6000} step={50} value={size} onChange={(e) => setSize(Number(e.target.value))} />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-xs text-ink-3">
            Minutes since creation <span className="num text-ink">{mins}</span>
          </span>
          <input type="range" min={0} max={30} value={mins} onChange={(e) => setMins(Number(e.target.value))} />
        </label>
      </div>
      <p className="mt-3 text-xs text-ink-3">
        Local simulation of the actual 141-gate netlist.{" "}
        {ref.allow === sim.outputs[0] ? "Matches the reference rule." : "MISMATCH with reference rule."}
      </p>
    </div>
  );
}
