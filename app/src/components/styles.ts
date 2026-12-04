// Plain class-name constants. Kept out of "use client" modules so server components receive the strings themselves.

/** Same look as Button, for navigation links. */
export const linkButtonCls = {
  primary:
    "inline-flex min-h-10 items-center justify-center gap-2 rounded-md bg-signal px-4 py-2.5 text-sm font-medium text-paper transition-colors hover:bg-[color-mix(in_srgb,var(--signal)_88%,white)]",
  secondary:
    "inline-flex min-h-10 items-center justify-center gap-2 rounded-md border border-rule-strong bg-raised px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:border-ink-3",
};
