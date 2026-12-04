"use client";

import { useState, type ButtonHTMLAttributes, type ReactNode } from "react";

export function cx(...c: (string | false | null | undefined)[]) {
  return c.filter(Boolean).join(" ");
}

export function Button({
  variant = "primary",
  className,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost" | "danger" }) {
  return (
    <button
      {...rest}
      className={cx(
        "inline-flex items-center justify-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-45",
        variant === "primary" && "bg-ink text-paper hover:bg-ink-2",
        variant === "secondary" && "border border-rule-strong bg-surface text-ink hover:bg-sunken",
        variant === "ghost" && "text-ink-2 hover:bg-sunken hover:text-ink",
        variant === "danger" && "bg-reject text-white hover:opacity-90",
        className,
      )}
    />
  );
}

export function Card({ title, aside, children, className, id }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cx("rounded-lg border border-rule bg-surface", className)}>
      {(title || aside) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-5 py-3">
          {title && <h2 className="text-sm font-semibold tracking-tight text-ink">{title}</h2>}
          {aside}
        </header>
      )}
      <div className="p-5">{children}</div>
    </section>
  );
}

export function Badge({ tone = "neutral", children }: { tone?: "neutral" | "pass" | "fail" | "local" | "info"; children: ReactNode }) {
  return (
    <span
      className={cx(
        "inline-flex items-center gap-1 rounded px-1.5 py-0.5 text-[11px] font-semibold uppercase tracking-wide",
        tone === "neutral" && "bg-sunken text-ink-2",
        tone === "pass" && "bg-signal-soft text-signal",
        tone === "fail" && "bg-reject-soft text-reject",
        tone === "local" && "bg-amber-soft text-amber",
        tone === "info" && "bg-[#e6edfa] text-[#1f4fa8]",
      )}
    >
      {children}
    </span>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  htmlFor,
}: {
  label: string;
  hint?: ReactNode;
  error?: string;
  children: ReactNode;
  htmlFor: string;
}) {
  return (
    <div className="flex flex-col gap-1.5">
      <label htmlFor={htmlFor} className="text-xs font-medium text-ink-2">
        {label}
      </label>
      {children}
      {error ? (
        <p id={`${htmlFor}-err`} role="alert" className="text-xs text-reject">
          {error}
        </p>
      ) : hint ? (
        <p className="text-xs text-ink-3">{hint}</p>
      ) : null}
    </div>
  );
}

export const inputCls =
  "w-full rounded-md border border-rule-strong bg-surface px-3 py-2 text-sm text-ink num placeholder:text-ink-3 aria-[invalid=true]:border-reject";

export function KV({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(110px,max-content)_1fr] gap-x-5 gap-y-2 text-sm">
      {rows.map(([k, v], i) => (
        <div key={i} className="contents">
          <dt className="text-ink-3">{k}</dt>
          <dd className="min-w-0 text-ink">{v}</dd>
        </div>
      ))}
    </dl>
  );
}

export function Mono({ children, className }: { children: ReactNode; className?: string }) {
  return <span className={cx("font-mono text-[13px]", className)}>{children}</span>;
}

export function Hash({ value, href, full }: { value: string; href?: string; full?: boolean }) {
  const [copied, setCopied] = useState(false);
  const shown = full || value.length <= 14 ? value : `${value.slice(0, 8)}…${value.slice(-6)}`;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="hex-wrap font-mono text-[13px] text-ink underline decoration-rule-strong underline-offset-2 hover:decoration-ink" title={value}>
          {shown}
        </a>
      ) : (
        <span className="hex-wrap font-mono text-[13px]" title={value}>
          {shown}
        </span>
      )}
      <button
        type="button"
        onClick={() => {
          navigator.clipboard?.writeText(value);
          setCopied(true);
          setTimeout(() => setCopied(false), 1200);
        }}
        className="rounded px-1 text-[11px] text-ink-3 hover:bg-sunken hover:text-ink"
        aria-label={`Copy ${value}`}
      >
        {copied ? "copied" : "copy"}
      </button>
    </span>
  );
}

export function Notice({ tone = "neutral", title, children }: { tone?: "neutral" | "local" | "fail" | "pass"; title?: string; children: ReactNode }) {
  return (
    <div
      role={tone === "fail" ? "alert" : "note"}
      className={cx(
        "rounded-md border px-4 py-3 text-sm",
        tone === "neutral" && "border-rule bg-sunken text-ink-2",
        tone === "local" && "border-[#ead7ad] bg-amber-soft text-[#5c3d00]",
        tone === "fail" && "border-[#efc9c1] bg-reject-soft text-reject",
        tone === "pass" && "border-[#bfe0d2] bg-signal-soft text-signal",
      )}
    >
      {title && <p className="mb-0.5 font-semibold">{title}</p>}
      <div>{children}</div>
    </div>
  );
}

export function PageHeader({ eyebrow, title, children }: { eyebrow: string; title: string; children?: ReactNode }) {
  return (
    <div className="mb-8 max-w-3xl">
      <p className="mb-2 text-xs font-semibold uppercase tracking-[0.14em] text-ink-3">{eyebrow}</p>
      <h1 className="font-display text-3xl leading-tight tracking-tight text-ink sm:text-4xl">{title}</h1>
      {children && <div className="mt-3 text-[15px] leading-relaxed text-ink-2">{children}</div>}
    </div>
  );
}

export function Verdict({ allow, label }: { allow: boolean | undefined; label?: string }) {
  if (allow === undefined) return <Badge>—</Badge>;
  return <Badge tone={allow ? "pass" : "fail"}>{label ?? (allow ? "Allow" : "Reject")}</Badge>;
}
