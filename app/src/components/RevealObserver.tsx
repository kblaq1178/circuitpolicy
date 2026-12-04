"use client";

import { useEffect } from "react";

/**
 * One-shot scroll reveals for elements marked data-reveal="rise" | "trace" | "list".
 * Content is visible without JavaScript: the hidden state only applies once this effect has
 * set html[data-motion="on"], and anything already on screen is marked revealed first.
 */
export function RevealObserver() {
  useEffect(() => {
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches || !("IntersectionObserver" in window)) return;
    const root = document.documentElement;
    const els = Array.from(document.querySelectorAll<HTMLElement>("[data-reveal]:not([data-revealed])"));
    const vh = window.innerHeight;
    for (const el of els) {
      if (el.dataset.reveal === "list") Array.from(el.children).forEach((c, i) => (c as HTMLElement).style.setProperty("--i", String(i)));
      const r = el.getBoundingClientRect();
      if (r.top < vh && r.bottom > 0) el.dataset.revealed = "";
    }
    root.dataset.motion = "on";
    // A "trace" element is fully clipped while hidden, so it never intersects itself: watch its parent instead.
    const byTarget = new Map<Element, HTMLElement[]>();
    for (const el of els) {
      if ("revealed" in el.dataset) continue;
      const target = el.dataset.reveal === "trace" && el.parentElement ? el.parentElement : el;
      byTarget.set(target, [...(byTarget.get(target) ?? []), el]);
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (!e.isIntersecting) continue;
          for (const el of byTarget.get(e.target) ?? []) el.dataset.revealed = "";
          io.unobserve(e.target);
        }
      },
      { rootMargin: "0px 0px -12% 0px", threshold: 0 },
    );
    for (const t of byTarget.keys()) io.observe(t);
    return () => {
      io.disconnect();
      delete root.dataset.motion;
    };
  }, []);
  return null;
}
