"use client";

import { useSearchParams } from "next/navigation";
import { useCallback, useEffect, useMemo, useState } from "react";
import { compile, fromQuery, toQuery, validate, type PolicyConfig } from "./policy";
import type { CompiledCircuit } from "./compiler";

/**
 * Policy configuration lives in the URL so every view (studio, simulator, inspector, publish) is shareable.
 * Edits write the URL with history.replaceState (integrated with useSearchParams; no server navigation) and
 * are held locally until useSearchParams reflects them, so controlled inputs update in the same render as
 * the keystroke or click. (router.replace commits asynchronously: a controlled radio snapped back to the old
 * value and fast typing could lag.) Any URL change clears the local copy, so the URL stays the source of truth.
 */
export function usePolicyQuery() {
  const sp = useSearchParams();
  const urlQuery = sp?.toString() ?? "";
  const [pending, setPending] = useState<string>();
  useEffect(() => setPending(undefined), [urlQuery]);
  const effective = pending ?? urlQuery;
  const cfg = useMemo(() => fromQuery(new URLSearchParams(effective)), [effective]);
  const issues = useMemo(() => validate(cfg), [cfg]);
  const compiled: CompiledCircuit | undefined = useMemo(() => {
    if (issues.length) return undefined;
    try {
      return compile(cfg.params);
    } catch {
      return undefined;
    }
  }, [cfg, issues]);
  const setCfg = useCallback(
    (c: PolicyConfig) => {
      const extra = new URLSearchParams(effective);
      const q = new URLSearchParams(toQuery(c));
      for (const k of ["processor", "circuit", "pool"]) {
        const v = extra.get(k);
        if (v) q.set(k, v);
      }
      const next = q.toString();
      setPending(next);
      window.history.replaceState(null, "", `?${next}`);
    },
    [effective],
  );
  return { cfg, setCfg, issues, compiled, query: toQuery(cfg), sp };
}
