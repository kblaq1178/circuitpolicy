"use client";

import { useMemo } from "react";
import { depths, parseNetlist } from "@/lib/netlist";

/** Input groups of the PolicyInput vector, used to label the left edge. */
function groupOf(bit: number): { name: string; color: string } {
  if (bit < 16) return { name: "size", color: "#3b5bab" };
  if (bit === 16) return { name: "zeroForOne", color: "#7a4fb0" };
  if (bit === 17) return { name: "exactInput", color: "#a35a12" };
  return { name: "minutes", color: "#0b6b4f" };
}

/**
 * Layered NAND-gate diagram: column = logic depth, row = emission order within that depth.
 * With `values` (from a local simulation), live wires are drawn dark and the output shows the decision.
 */
export function CircuitDiagram({ netlist, nIn, values, height = 340 }: { netlist: Uint8Array; nIn: number; values?: boolean[]; height?: number }) {
  const layout = useMemo(() => {
    const gates = parseNetlist(netlist, nIn);
    const d = depths(gates, nIn);
    const maxDepth = Math.max(1, ...gates.map((g) => d[g.node]));
    const cols: number[][] = Array.from({ length: maxDepth + 1 }, () => []);
    for (let i = 0; i < nIn; i++) cols[0].push(2 + i);
    for (const g of gates) cols[d[g.node]].push(g.node);
    const W = Math.max(520, maxDepth * 20 + 150);
    const fsz = Math.max(11, Math.round(W / 70));
    const H = Math.max(height, Math.round(W * 0.46));
    const pos = new Map<number, [number, number]>();
    cols.forEach((nodes, c) => {
      const x = 40 + fsz * 7 + (c * (W - 90 - fsz * 7)) / maxDepth;
      nodes.forEach((n, r) => {
        const y = 14 + ((r + 0.5) * (H - 28)) / nodes.length;
        pos.set(n, [x, y]);
      });
    });
    return { gates, pos, W, H, maxDepth, fs: Math.max(11, Math.round(W / 70)) };
  }, [netlist, nIn, height]);

  const { gates, pos, W, H, fs } = layout;
  const out = gates[gates.length - 1];
  const outVal = values?.[out.node];

  return (
    <figure className="w-full overflow-x-auto rounded-md border border-rule bg-[#fbfaf7]">
      <svg viewBox={`0 0 ${W + 40} ${H}`} width="100%" style={{ minWidth: 520 }} role="img" aria-label={`Circuit diagram: ${nIn} inputs, ${gates.length} NAND gates, 1 output`}>
        <g strokeWidth={0.6} fill="none">
          {gates.map((g) => {
            const [x, y] = pos.get(g.node)!;
            return [g.a, g.b].map((src, k) => {
              const p = pos.get(src);
              if (!p) return null;
              const live = values ? values[src] : false;
              return (
                <path
                  key={`${g.node}-${k}`}
                  d={`M${p[0]},${p[1]} C${(p[0] + x) / 2},${p[1]} ${(p[0] + x) / 2},${y} ${x},${y}`}
                  stroke={values ? (live ? "#15171a" : "#d2cec4") : "#b9b4a8"}
                  strokeOpacity={values ? (live ? 0.75 : 0.6) : 0.55}
                />
              );
            });
          })}
        </g>
        {Array.from({ length: nIn }, (_, i) => {
          const [x, y] = pos.get(2 + i)!;
          const g = groupOf(i);
          const on = values?.[2 + i];
          return (
            <g key={`in${i}`}>
              <circle cx={x} cy={y} r={3.2} fill={on ? g.color : "#fff"} stroke={g.color} strokeWidth={1.2} />
              {(i === 0 || groupOf(i - 1).name !== g.name) && (
                <text x={x - 8} y={y + 3.5} textAnchor="end" fontSize={fs} fill={g.color} fontFamily="var(--font-mono)">
                  {g.name}
                </text>
              )}
            </g>
          );
        })}
        {gates.map((g) => {
          const [x, y] = pos.get(g.node)!;
          const v = values?.[g.node];
          return <rect key={g.node} x={x - 2.6} y={y - 2.6} width={5.2} height={5.2} rx={1} fill={values ? (v ? "#15171a" : "#fff") : "#6f737a"} stroke="#6f737a" strokeWidth={0.6} />;
        })}
        {(() => {
          const [x, y] = pos.get(out.node)!;
          const c = outVal === undefined ? "#15171a" : outVal ? "#0b6b4f" : "#a8321f";
          return (
            <g>
              <line x1={x} y1={y} x2={x + 18} y2={y} stroke={c} strokeWidth={1.5} />
              <circle cx={x + 22} cy={y} r={5} fill={c} />
              <text x={x + 22} y={y - 10} textAnchor="middle" fontSize={fs} fill={c} fontFamily="var(--font-mono)">
                {outVal === undefined ? "out" : outVal ? "1" : "0"}
              </text>
            </g>
          );
        })()}
      </svg>
      <figcaption className="flex flex-wrap gap-x-4 gap-y-1 border-t border-rule px-3 py-2 text-[11px] text-ink-3">
        <span>
          {nIn} inputs · {gates.length} NAND gates · depth {layout.maxDepth} · 1 output
        </span>
        <span>Columns are logic depth; the last gate is the output.</span>
        {values && <span>Dark wires carry 1 for the simulated swap.</span>}
      </figcaption>
    </figure>
  );
}
