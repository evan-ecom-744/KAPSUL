"use client";
// Petites pièces réutilisables : pastille de ligne, badge de statut, en-tête, état vide.
import Link from "next/link";
import type { CSSProperties, ReactNode } from "react";
import type { LineKey, Option, Tone } from "@/lib/types";
import { LINE_MAP } from "@/lib/lines";
import Icon from "./Icon";

export function lineStyle(line: LineKey | undefined): CSSProperties {
  const l = line ? LINE_MAP[line] : undefined;
  return l ? ({ ["--lc" as string]: l.color, ["--lc-ink" as string]: l.ink } as CSSProperties) : {};
}

/** Pastille de module : icône blanche sur fond coloré (style Horizon). */
export function Pastille({ line, size = "md", ring }: { line: LineKey; size?: "sm" | "md" | "lg" | "xl"; ring?: boolean }) {
  const l = LINE_MAP[line];
  const px = size === "sm" ? 13 : size === "lg" ? 22 : size === "xl" ? 28 : 16;
  return (
    <span className={`pastille ${size === "md" ? "" : size} ${ring ? "ring" : ""}`} style={lineStyle(line)} title={l.name}>
      <Icon name={l.icon} size={px} />
    </span>
  );
}

/** Icône d'une entrée (page) dans la couleur de son module. */
export function ModIcon({ line, icon, size = 15 }: { line: LineKey; icon: string; size?: number }) {
  return (
    <span className="mod-ic" style={lineStyle(line)}>
      <Icon name={icon} size={size} />
    </span>
  );
}

export function Badge({ tone = "neutral", children, dot = true }: { tone?: Tone; children: ReactNode; dot?: boolean }) {
  return <span className={`badge tone-${tone} ${dot ? "" : "no-dot"}`}>{children}</span>;
}

export function StatusBadge({ opt }: { opt?: Option }) {
  if (!opt) return null;
  return <Badge tone={opt.tone}>{opt.label}</Badge>;
}

export function PageHead({
  line,
  eyebrow,
  title,
  subtitle,
  actions,
  big = true,
}: {
  line?: LineKey;
  eyebrow?: ReactNode;
  title: ReactNode;
  subtitle?: ReactNode;
  actions?: ReactNode;
  big?: boolean;
}) {
  return (
    <div className="page-head" style={lineStyle(line)}>
      <div className="titles">
        {eyebrow && (
          <div className="eyebrow">
            <span className="bar" />
            {eyebrow}
          </div>
        )}
        <h1 className={big ? "title-xl" : "title-lg"}>{title}</h1>
        {subtitle && <p className="subtitle">{subtitle}</p>}
      </div>
      {actions && <div className="head-actions">{actions}</div>}
    </div>
  );
}

export function Empty({
  title = "Rien pour l'instant",
  text,
  action,
  line,
}: {
  title?: string;
  text?: ReactNode;
  action?: ReactNode;
  line?: LineKey;
}) {
  return (
    <div className="empty" style={lineStyle(line || "bureau")}>
      <div className="empty-art">
        <span />
        <Icon name={line ? LINE_MAP[line].icon : "sparkles"} size={26} />
      </div>
      <h3>{title}</h3>
      {text && <p className="muted" style={{ maxWidth: 420 }}>{text}</p>}
      {action}
    </div>
  );
}

export function Card({
  title,
  icon,
  actions,
  children,
  className = "",
  bodyClass = "",
  style,
}: {
  title?: ReactNode;
  icon?: string;
  actions?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClass?: string;
  style?: CSSProperties;
}) {
  return (
    <section className={`card ${className}`} style={style}>
      {(title || actions) && (
        <div className="card-head">
          {icon && <Icon name={icon} size={17} />}
          {title && <h3>{title}</h3>}
          {actions && <div className="row" style={{ marginLeft: "auto" }}>{actions}</div>}
        </div>
      )}
      <div className={`card-body ${bodyClass}`}>{children}</div>
    </section>
  );
}

export function Spinner({ size = 16 }: { size?: number }) {
  return (
    <span style={{ display: "inline-flex", animation: "spin 0.9s linear infinite" }}>
      <Icon name="loader" size={size} />
    </span>
  );
}

export function LinkBtn({ href, children, className = "btn", icon }: { href: string; children?: ReactNode; className?: string; icon?: string }) {
  return (
    <Link href={href} className={className}>
      {icon && <Icon name={icon} size={15} />}
      {children}
    </Link>
  );
}

export function Delta({ value, suffix = "%", invert }: { value: number | null | undefined; suffix?: string; invert?: boolean }) {
  if (value === null || value === undefined || !isFinite(value)) return null;
  const v = Math.round(value);
  const good = invert ? v < 0 : v > 0;
  const cls = v === 0 ? "" : good ? "up" : "down";
  return (
    <span className={`delta ${cls}`}>
      {v > 0 ? "▲ +" : v < 0 ? "▼ " : ""}
      {v}
      {suffix}
    </span>
  );
}
