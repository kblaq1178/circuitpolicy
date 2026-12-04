// Plain class-name constants. Kept out of "use client" modules so server components receive the strings themselves.

/** Same look as Button, for navigation links. */
export const linkButtonCls = {
  primary:
    "press inline-flex min-h-11 items-center justify-center gap-2 rounded-md bg-signal px-5 py-2.5 text-sm font-medium text-paper transition-[background-color,transform] duration-150 hover:bg-signal-hover",
  secondary:
    "press inline-flex min-h-11 items-center justify-center gap-2 rounded-md border border-rule-strong bg-raised px-5 py-2.5 text-sm font-medium text-ink transition-[background-color,border-color,transform] duration-150 hover:border-ink-3",
  /** Quiet text action: an underlined link with an arrow that nudges on hover. */
  text: "group inline-flex min-h-11 items-center gap-1.5 text-sm font-medium text-ink-2 underline decoration-rule-strong underline-offset-[6px] transition-colors duration-150 hover:text-ink hover:decoration-ink",
};
