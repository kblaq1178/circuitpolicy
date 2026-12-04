/**
 * Recover a policy's template parameters from its netlist alone, then PROVE the recovery by recompiling
 * the template and comparing bytes. Probing uses the local NAND simulator on the on-chain netlist.
 * If the recompiled bytes differ, the circuit is reported as unrecognised (never guessed).
 */
import { bytesEqual, simulate } from "./netlist";
import { compile, encodeInput, MAX_FIELD, type PolicyParams } from "./policy";

type Probe = (size: number, zf: boolean, ex: boolean, mins: number) => boolean;

function prober(netlist: Uint8Array, nIn: number): Probe {
  const nBytes = Math.ceil(nIn / 8);
  return (size, zf, ex, mins) => simulate(netlist, nIn, 1, encodeInput(size, zf, ex, mins, nBytes)).outputs[0];
}

/** largest s in [0, 65535] with f(s) true, assuming f is monotone non-increasing; -1 if none */
function maxTrue(f: (s: number) => boolean): number {
  if (!f(0)) return -1;
  let lo = 0;
  let hi = MAX_FIELD;
  if (f(hi)) return hi;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (f(mid)) lo = mid;
    else hi = mid;
  }
  return lo;
}

export function recognize(netlist: Uint8Array, nIn: number, nOut: number): PolicyParams | undefined {
  if (nOut !== 1 || netlist.length % 7 !== 0) return undefined;
  let p: Probe;
  try {
    p = prober(netlist, nIn);
    p(0, false, false, 0);
  } catch {
    return undefined;
  }
  const candidates: PolicyParams[] = [];
  if (nIn === 16) {
    const k = maxTrue((s) => p(s, false, false, 0));
    if (k >= 0) candidates.push({ template: "sizeCap", k });
  } else if (nIn === 18) {
    for (const dir of [true, false]) {
      const k = maxTrue((s) => p(s, dir, true, 0));
      if (k >= 0) candidates.push({ template: "directionalCap", k, zeroForOne: dir });
    }
  } else if (nIn === 34) {
    const kEarly = maxTrue((s) => p(s, true, true, 0));
    const kLate = maxTrue((s) => p(s, true, true, MAX_FIELD));
    if (kEarly >= 0 && kLate >= 0) {
      // smallest minute at which kLate is allowed
      let lo = 0;
      let hi = MAX_FIELD;
      if (!p(kLate, true, true, 0)) {
        while (hi - lo > 1) {
          const mid = (lo + hi) >> 1;
          if (p(kLate, true, true, mid)) hi = mid;
          else lo = mid;
        }
        candidates.push({ template: "launchGuard", kEarly, tMin: hi, kLate });
      }
    }
  }
  for (const c of candidates) {
    try {
      const r = compile(c);
      if (r.nIn === nIn && bytesEqual(r.netlist, netlist)) return c;
    } catch {
      /* not representable */
    }
  }
  return undefined;
}
