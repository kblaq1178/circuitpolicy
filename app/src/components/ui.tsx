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
        "press inline-flex min-h-9 items-center justify-center gap-2 rounded-md px-3.5 py-2 text-sm font-medium transition-[background-color,border-color,color,transform] duration-150 disabled:cursor-not-allowed disabled:opacity-40",
        variant === "primary" && "bg-signal text-paper hover:bg-signal-hover",
        variant === "secondary" && "border border-rule-strong bg-raised text-ink hover:border-ink-3 hover:bg-[#1e1e1e]",
        variant === "ghost" && "text-ink-2 hover:bg-raised hover:text-ink",
        variant === "danger" && "border border-reject-line bg-reject-soft text-reject hover:border-reject",
        className,
      )}
    />
  );
}

export { linkButtonCls } from "./styles";

export function Card({ title, aside, children, className, id }: { title?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string; id?: string }) {
  return (
    <section id={id} className={cx("min-w-0 rounded-xl border border-rule bg-surface", className)}>
      {(title || aside) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-rule px-5 py-3.5">
          {title && <h2 className="text-[15px] font-semibold tracking-[-0.01em] text-ink">{title}</h2>}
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
        "inline-flex items-center gap-1 whitespace-nowrap rounded-full border px-2 py-0.5 text-meta font-medium",
        tone === "neutral" && "border-rule-strong bg-sunken text-ink-2",
        tone === "pass" && "border-pass-line bg-pass-soft text-pass",
        tone === "fail" && "border-reject-line bg-reject-soft text-reject",
        tone === "local" && "border-amber-line bg-amber-soft text-amber",
        tone === "info" && "border-rule-strong bg-info-soft text-info",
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
    <div className="flex min-w-0 flex-col gap-1.5">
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
  "w-full min-w-0 rounded-md border border-rule-strong bg-sunken px-3 py-2 text-sm text-ink num placeholder:text-ink-3 transition-colors hover:border-ink-3 focus:border-signal focus:outline-none focus-visible:outline-2 focus-visible:outline-offset-1 aria-[invalid=true]:border-reject disabled:opacity-50";

export function KV({ rows }: { rows: [ReactNode, ReactNode][] }) {
  return (
    <dl className="grid grid-cols-[minmax(96px,max-content)_minmax(0,1fr)] gap-x-5 gap-y-2.5 text-sm">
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
  return <span className={cx("font-mono text-[12.5px]", className)}>{children}</span>;
}

export function Hash({ value, href, full }: { value: string; href?: string; full?: boolean }) {
  const [copied, setCopied] = useState(false);
  const shown = full || value.length <= 14 ? value : `${value.slice(0, 8)}…${value.slice(-6)}`;
  return (
    <span className="inline-flex max-w-full items-center gap-1.5">
      {href ? (
        <a href={href} target="_blank" rel="noreferrer" className="hex-wrap font-mono text-[12.5px] text-ink underline decoration-rule-strong underline-offset-2 transition-colors hover:decoration-ink" title={value}>
          {shown}
        </a>
      ) : (
        <span className="hex-wrap font-mono text-[12.5px]" title={value}>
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
        className="press relative -my-1 inline-flex min-h-7 min-w-12 items-center justify-center rounded px-1.5 text-meta text-ink-3 transition-colors duration-150 hover:bg-raised hover:text-ink"
        aria-label={`Copy ${value}`}
      >
        {copied ? (
          <span key="done" className="tick-in inline-flex items-center gap-1 text-ink">
            <svg width="10" height="10" viewBox="0 0 10 10" aria-hidden>
              <path d="M1.5 5.2 4 7.5l4.5-5" fill="none" stroke="currentColor" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
            copied
          </span>
        ) : (
          "copy"
        )}
      </button>
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </span>
  );
}

export function Notice({ tone = "neutral", title, children }: { tone?: "neutral" | "local" | "fail" | "pass"; title?: string; children: ReactNode }) {
  return (
    <div
      role={tone === "fail" ? "alert" : "note"}
      className={cx(
        "rounded-lg border px-4 py-3 text-sm",
        tone === "neutral" && "border-rule bg-sunken text-ink-2",
        tone === "local" && "border-amber-line bg-amber-soft text-amber",
        tone === "fail" && "border-reject-line bg-reject-soft text-reject",
        tone === "pass" && "border-pass-line bg-pass-soft text-pass",
      )}
    >
      {title && <p className="mb-0.5 font-semibold">{title}</p>}
      <div className="[&_a]:underline">{children}</div>
    </div>
  );
}

export function PageHeader({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) {
  return (
    <div className="mb-10 flex flex-col gap-5 lg:flex-row lg:items-end lg:justify-between">
      <div className="max-w-3xl">
        <h1 className="text-[30px] font-semibold leading-[1.08] tracking-[-0.03em] text-ink sm:text-[40px]">{title}</h1>
        {children && <div className="mt-4 max-w-[68ch] text-[15px] leading-relaxed text-ink-2">{children}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function Verdict({ allow, label }: { allow: boolean | undefined; label?: string }) {
  if (allow === undefined) return <Badge>—</Badge>;
  return (
    <Badge tone={allow ? "pass" : "fail"}>
      <span aria-hidden>{allow ? "✓" : "✕"}</span>
      {label ?? (allow ? "Allow" : "Reject")}
    </Badge>
  );
}

/** Large decision display: the dominant element of the simulator and the trade check. */
export function Decision({ allow, title, detail, testId }: { allow: boolean; title: string; detail?: ReactNode; testId?: string }) {
  return (
    <div
      data-testid={testId}
      role="status"
      className={cx(
        "rounded-lg border p-4 transition-[background-color,border-color] duration-200 ease-[var(--ease-out)]",
        allow ? "border-pass-line bg-pass-soft" : "border-reject-line bg-reject-soft",
      )}
    >
      <div key={String(allow)} className="verdict-in flex items-start gap-4">
        <span
          aria-hidden
          className={cx("verdict-mark flex h-10 w-10 shrink-0 items-center justify-center rounded-md", allow ? "bg-pass text-paper" : "bg-reject text-paper")}
        >
          <svg width="18" height="18" viewBox="0 0 18 18">
            {allow ? (
              <path d="M3.5 9.5 7.2 13 14.5 5" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" />
            ) : (
              <path d="M4.5 4.5l9 9M13.5 4.5l-9 9" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" />
            )}
          </svg>
        </span>
        <div className="min-w-0">
          <p className={cx("text-title font-semibold tracking-[-0.015em]", allow ? "text-pass" : "text-reject")}>{title}</p>
          {detail && <div className="mt-0.5 text-sm text-ink-2">{detail}</div>}
        </div>
      </div>
    </div>
  );
}

export function Stat({ label, value, hint }: { label: string; value: ReactNode; hint?: string }) {
  return (
    <div className="min-w-0 rounded-lg border border-rule bg-sunken px-3 py-2.5">
      <p className="text-meta font-medium text-ink-3">{label}</p>
      <p className="num mt-1 truncate text-lg font-semibold tracking-tight text-ink">{value}</p>
      {hint && <p className="mt-0.5 text-xs text-ink-3">{hint}</p>}
    </div>
  );
}
