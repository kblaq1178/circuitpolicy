"use client";

import { useId, useMemo, useState } from "react";
import { depths, parseNetlist } from "@/lib/netlist";
import { cx } from "./ui";

/** Input groups of the PolicyInput vector (bits 0–15 size, 16 zeroForOne, 17 exactInput, 18+ minutes). */
const GROUPS = [
  { name: "size", color: "var(--lane-size)", test: (b: number) => b < 16 },
  { name: "zeroForOne", color: "var(--lane-dir)", test: (b: number) => b === 16 },
  { name: "exactInput", color: "var(--lane-type)", test: (b: number) => b === 17 },
  { name: "minutes", color: "var(--lane-time)", test: (b: number) => b >= 18 },
] as const;
const groupOf = (bit: number) => GROUPS.find((g) => g.test(bit))!;
const ZOOMS = [1, 1.5, 2, 3];

/**
 * Layered NAND-gate diagram of the real netlist: column = logic depth, row = emission order within that depth.
 * With `values` (from a local simulation) wires and gates carrying 1 are lit and the output shows the decision.
 * Zoom widens the drawing; the frame scrolls to pan.
 */
export function CircuitDiagram({ netlist, nIn, values, height = 340 }: { netlist: Uint8Array; nIn: number; values?: boolean[]; height?: number }) {
  const descId = useId();
  const [zoom, setZoom] = useState(0);
  const layout = useMemo(() => {
    const gates = parseNetlist(netlist, nIn);
    const d = depths(gates, nIn);
    const maxDepth = Math.max(1, ...gates.map((g) => d[g.node]));
    const cols: number[][] = Array.from({ length: maxDepth + 1 }, () => []);
    for (let i = 0; i < nIn; i++) cols[0].push(2 + i);
    for (const g of gates) cols[d[g.node]].push(g.node);
    const W = Math.max(520, maxDepth * 20 + 150);
    const fs = Math.max(11, Math.round(W / 70));
    const H = Math.max(height, Math.round(W * 0.46));
    const left = 40 + fs * 7;
    const pos = new Map<number, [number, number]>();
    cols.forEach((nodes, c) => {
      const x = left + (c * (W - 90 - fs * 7)) / maxDepth;
      nodes.forEach((n, r) => {
        const y = 14 + ((r + 0.5) * (H - 28)) / nodes.length;
        pos.set(n, [x, y]);
      });
    });
    // contiguous input groups present in this circuit
    const groups: { name: string; color: string; from: number; to: number }[] = [];
    for (let i = 0; i < nIn; i++) {
      const g = groupOf(i);
      const last = groups[groups.length - 1];
      if (last && last.name === g.name) last.to = i;
      else groups.push({ name: g.name, color: g.color, from: i, to: i });
    }
    const perDepth = cols.slice(1).map((c) => c.length);
    return { gates, pos, W, H, maxDepth, fs, groups, perDepth };
  }, [netlist, nIn, height]);

  const { gates, pos, W, H, fs, groups } = layout;
  const out = gates[gates.length - 1];
  const outVal = values?.[out.node];
  const lit = values ? gates.filter((g) => values[g.node]).length : 0;
  const z = ZOOMS[zoom];
  const outColor = outVal === undefined ? "var(--ink-2)" : outVal ? "var(--signal)" : "var(--reject)";

  return (
    <figure className="w-full min-w-0 overflow-hidden rounded-lg border border-rule bg-sunken">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule px-3 py-2">
        <ul className="flex flex-wrap gap-x-3 gap-y-1 font-mono text-[10.5px] text-ink-3" aria-label="Input groups">
          {groups.map((g) => (
            <li key={g.name} className="flex items-center gap-1.5">
              <span aria-hidden className="h-2 w-2 rounded-full" style={{ background: g.color }} />
              {g.name}
              <span className="text-ink-3/70">
                [{g.from}
                {g.to !== g.from ? `–${g.to}` : ""}]
              </span>
            </li>
          ))}
          {values && (
            <li className="flex items-center gap-1.5">
              <span aria-hidden className="h-0.5 w-3 rounded bg-signal" />
              carries 1
            </li>
          )}
        </ul>
        <div className="ml-auto flex items-center gap-1" role="group" aria-label="Zoom">
          <button type="button" className="h-7 w-7 rounded border border-rule-strong text-ink-2 hover:text-ink disabled:opacity-40" onClick={() => setZoom(Math.max(0, zoom - 1))} disabled={zoom === 0} aria-label="Zoom out">
            −
          </button>
          <span className="num w-10 text-center font-mono text-[11px] text-ink-3" aria-live="polite">
            {Math.round(z * 100)}%
          </span>
          <button type="button" className="h-7 w-7 rounded border border-rule-strong text-ink-2 hover:text-ink disabled:opacity-40" onClick={() => setZoom(Math.min(ZOOMS.length - 1, zoom + 1))} disabled={zoom === ZOOMS.length - 1} aria-label="Zoom in">
            +
          </button>
        </div>
      </div>
      <div className={cx("overflow-auto", zoom > 0 && "max-h-[520px] cursor-grab")} tabIndex={zoom > 0 ? 0 : undefined} aria-label={zoom > 0 ? "Circuit diagram, scroll to pan" : undefined}>
        <svg
          viewBox={`0 0 ${W + 70} ${H}`}
          width={`${z * 100}%`}
          style={{ minWidth: 520 * z }}
          role="img"
          aria-labelledby={descId}
        >
          <desc id={descId}>
            {`Circuit diagram: ${nIn} inputs (${groups.map((g) => g.name).join(", ")}), ${gates.length} NAND gates over ${layout.maxDepth} levels of logic, 1 output.`}
            {outVal !== undefined && ` For the simulated swap ${lit} gates output 1 and the circuit outputs ${outVal ? "1 (allow)" : "0 (reject)"}.`}
          </desc>
          {/* input group brackets */}
          {groups.map((g) => {
            const y0 = pos.get(2 + g.from)![1] - 5;
            const y1 = pos.get(2 + g.to)![1] + 5;
            const x = pos.get(2)![0] - 8;
            return (
              <g key={g.name}>
                <path d={`M${x},${y0} h-3 V${y1} h3`} stroke={g.color} strokeWidth={1} fill="none" strokeOpacity={0.7} />
                <text x={x - 8} y={(y0 + y1) / 2 + fs * 0.35} textAnchor="end" fontSize={fs} fill={g.color} fontFamily="var(--font-mono)">
                  {g.name}
                </text>
              </g>
            );
          })}
          <g strokeWidth={0.7} fill="none">
            {gates.map((g) =>
              [g.a, g.b].map((src, k) => {
                const p = pos.get(src);
                if (!p) return null;
                const [x, y] = pos.get(g.node)!;
                const live = values ? values[src] : false;
                return (
                  <path
                    key={`${g.node}-${k}`}
                    d={`M${p[0]},${p[1]} C${(p[0] + x) / 2},${p[1]} ${(p[0] + x) / 2},${y} ${x},${y}`}
                    stroke={live ? "var(--signal)" : "var(--ink-3)"}
                    strokeOpacity={values ? (live ? 0.85 : 0.22) : 0.38}
                    strokeWidth={live ? 0.9 : 0.7}
                  />
                );
              }),
            )}
          </g>
          {Array.from({ length: nIn }, (_, i) => {
            const [x, y] = pos.get(2 + i)!;
            const g = groupOf(i);
            const on = values?.[2 + i];
            return <circle key={`in${i}`} cx={x} cy={y} r={3.2} fill={on ? g.color : "var(--paper)"} stroke={g.color} strokeWidth={1.2} />;
          })}
          {gates.map((g) => {
            const [x, y] = pos.get(g.node)!;
            const v = values?.[g.node];
            return (
              <rect
                key={g.node}
                x={x - 2.6}
                y={y - 2.6}
                width={5.2}
                height={5.2}
                rx={1}
                fill={values ? (v ? "var(--signal)" : "var(--surface)") : "var(--ink-3)"}
                stroke={values && v ? "var(--signal)" : "var(--ink-3)"}
                strokeWidth={0.6}
              />
            );
          })}
          {(() => {
            const [x, y] = pos.get(out.node)!;
            return (
              <g>
                <line x1={x} y1={y} x2={x + 18} y2={y} stroke={outColor} strokeWidth={1.5} />
                <circle cx={x + 23} cy={y} r={5.5} fill={outColor} />
                <text x={x + 23} y={y - 11} textAnchor="middle" fontSize={fs} fill={outColor} fontFamily="var(--font-mono)" fontWeight={600}>
                  {outVal === undefined ? "out" : outVal ? "1 allow" : "0 reject"}
                </text>
              </g>
            );
          })()}
        </svg>
      </div>
      <figcaption className="border-t border-rule px-3 py-2 text-[11px] text-ink-3">
        <p className="num">
          {nIn} inputs · {gates.length} NAND gates · depth {layout.maxDepth} · 1 output
          {values ? ` · ${lit} gates carry 1` : ""}. Columns are logic depth; the last gate is the output.
        </p>
        <details className="mt-1.5">
          <summary className="cursor-pointer select-none text-ink-2 hover:text-ink">Gate list ({gates.length})</summary>
          <p className="mt-2 text-ink-3">
            Nodes 0 and 1 are reserved, n2…n{nIn + 1} are the inputs. Each gate is NAND(a, b); gates per depth: {layout.perDepth.join(" · ")}.
          </p>
          <ol className="mt-2 grid max-h-48 grid-cols-2 gap-x-4 overflow-auto font-mono text-[10.5px] text-ink-2 sm:grid-cols-4">
            {gates.map((g) => (
              <li key={g.node} className={cx(values?.[g.node] && "text-signal")}>
                n{g.node} = NAND(n{g.a}, n{g.b})
              </li>
            ))}
          </ol>
        </details>
      </figcaption>
    </figure>
  );
}
