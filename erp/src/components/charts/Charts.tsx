"use client";
// Graphiques SVG maison : traits fins, grilles discrètes, info-bulle au survol,
// et toujours une vue tableau jumelle (accessibilité).
import { useRef, useState, type ReactNode } from "react";
import Icon from "../Icon";

function niceStep(raw: number): number {
  if (raw <= 0) return 1;
  const exp = Math.pow(10, Math.floor(Math.log10(raw)));
  const f = raw / exp;
  const nf = f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10;
  return nf * exp;
}
/** Plafond « rond » : un multiple d'un pas lisible (1, 2, 2,5 ou 5 × 10ⁿ). */
function niceMax(v: number): number {
  if (v <= 0) return 1;
  const step = niceStep(v / 4);
  return Math.ceil(v / step - 1e-9) * step;
}
function ticks(min: number, max: number): number[] {
  const step = niceStep((max - min) / 4);
  const out: number[] = [];
  for (let t = Math.ceil(min / step - 1e-9) * step; t <= max + step * 1e-6; t += step) out.push(Math.round(t * 100) / 100);
  return out;
}
const compact = (v: number) => {
  const a = Math.abs(v);
  const fmt = (n: number) => n.toLocaleString("fr-FR", { maximumFractionDigits: 1 });
  if (a >= 1_000_000) return `${fmt(v / 1_000_000)} M`;
  if (a >= 1000) return `${fmt(v / 1000)} k`;
  return fmt(v);
};

interface TipState {
  x: number;
  y: number;
  content: ReactNode;
}

function Tip({ tip }: { tip: TipState | null }) {
  if (!tip) return null;
  return (
    <div className="chart-tip" style={{ left: tip.x, top: tip.y }}>
      {tip.content}
    </div>
  );
}

// ——— Barres groupées (ex. CA vs dépenses) ———
export interface Series {
  name: string;
  color: string;
}
export function BarChart({
  data,
  series,
  format,
  height = 260,
}: {
  data: { label: string; values: number[] }[];
  series: Series[];
  format: (v: number) => string;
  height?: number;
}) {
  const W = 720;
  const H = height;
  const pad = { l: 44, r: 8, t: 12, b: 28 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const max = niceMax(Math.max(1, ...data.flatMap((d) => d.values)));
  const groupW = iw / Math.max(data.length, 1);
  const barW = Math.min(24, (groupW * 0.72 - (series.length - 1) * 2) / series.length);
  const gap = 2;
  const wrap = useRef<HTMLDivElement>(null);
  const [tip, setTip] = useState<TipState | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const y = (v: number) => pad.t + ih - (v / max) * ih;

  const show = (e: React.MouseEvent, content: ReactNode, key: string) => {
    const box = wrap.current!.getBoundingClientRect();
    setTip({ x: e.clientX - box.left, y: e.clientY - box.top, content });
    setHover(key);
  };

  return (
    <div className="chart" ref={wrap} onMouseLeave={() => (setTip(null), setHover(null))}>
      {series.length > 1 && (
        <div className="legend" style={{ marginBottom: 8 }}>
          {series.map((s) => (
            <span key={s.name}>
              <i style={{ background: s.color }} />
              {s.name}
            </span>
          ))}
        </div>
      )}
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Graphique en barres : ${series.map((s) => s.name).join(", ")}`}>
        <g className="grid">
          {ticks(0, max).map((t) => (
            <line key={t} x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
          ))}
        </g>
        <g className="axis">
          {ticks(0, max).map((t) => (
            <text key={t} x={pad.l - 8} y={y(t) + 4} textAnchor="end">
              {compact(t)}
            </text>
          ))}
          {data.map((d, i) => (
            <text key={d.label} x={pad.l + groupW * i + groupW / 2} y={H - 8} textAnchor="middle">
              {d.label}
            </text>
          ))}
        </g>
        <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--ink-4)" strokeWidth={1} />
        {data.map((d, i) => {
          const totalW = series.length * barW + (series.length - 1) * gap;
          const x0 = pad.l + groupW * i + (groupW - totalW) / 2;
          return (
            <g key={d.label}>
              {d.values.map((v, j) => {
                const x = x0 + j * (barW + gap);
                const top = y(Math.max(v, 0));
                const h = Math.max(0, y(0) - top);
                const r = Math.min(4, h, barW / 2);
                const key = `${i}-${j}`;
                const path = `M${x},${y(0)} V${top + r} Q${x},${top} ${x + r},${top} H${x + barW - r} Q${x + barW},${top} ${x + barW},${top + r} V${y(0)} Z`;
                return (
                  <g key={j}>
                    <path d={h > 0 ? path : ""} fill={series[j].color} opacity={hover && hover !== key ? 0.55 : 1} />
                    <rect
                      x={x - 2}
                      y={pad.t}
                      width={barW + 4}
                      height={ih}
                      fill="transparent"
                      onMouseMove={(e) =>
                        show(
                          e,
                          <>
                            <div className="muted">{d.label}</div>
                            <div className="tip-row">
                              <span className="tip-key" style={{ background: series[j].color }} />
                              {series[j].name} <span className="v">{format(v)}</span>
                            </div>
                          </>,
                          key,
                        )
                      }
                    />
                  </g>
                );
              })}
            </g>
          );
        })}
      </svg>
      <Tip tip={tip} />
    </div>
  );
}

// ——— Courbe (ex. trésorerie) ———
export function LineChart({
  points,
  color = "var(--series-1)",
  format,
  height = 240,
  name,
}: {
  points: { label: string; value: number }[];
  color?: string;
  format: (v: number) => string;
  height?: number;
  name: string;
}) {
  const W = 720;
  const H = height;
  const pad = { l: 48, r: 10, t: 12, b: 28 };
  const iw = W - pad.l - pad.r;
  const ih = H - pad.t - pad.b;
  const vals = points.map((p) => p.value);
  const rawMin = Math.min(0, ...vals);
  const rawMax = Math.max(1, ...vals);
  const step = niceStep((rawMax - rawMin) / 4);
  const max = Math.ceil(rawMax / step - 1e-9) * step;
  const min = rawMin < 0 ? Math.floor(rawMin / step + 1e-9) * step : 0;
  const x = (i: number) => pad.l + (points.length <= 1 ? iw / 2 : (iw * i) / (points.length - 1));
  const y = (v: number) => pad.t + ih - ((v - min) / (max - min)) * ih;
  const wrap = useRef<HTMLDivElement>(null);
  const [idx, setIdx] = useState<number | null>(null);
  const d = points.map((p, i) => `${i ? "L" : "M"}${x(i)},${y(p.value)}`).join(" ");
  const area = points.length ? `${d} L${x(points.length - 1)},${y(Math.max(min, 0))} L${x(0)},${y(Math.max(min, 0))} Z` : "";
  const labelEvery = Math.ceil(points.length / 8);

  const onMove = (e: React.MouseEvent<SVGRectElement>) => {
    const svg = e.currentTarget.ownerSVGElement!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX;
    pt.y = e.clientY;
    const loc = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    const i = Math.round(((loc.x - pad.l) / iw) * (points.length - 1));
    setIdx(Math.max(0, Math.min(points.length - 1, i)));
  };
  const tipPos = (() => {
    if (idx === null || !wrap.current) return null;
    const box = wrap.current.getBoundingClientRect();
    const scale = box.width / W;
    return { x: x(idx) * scale, y: y(points[idx].value) * scale };
  })();

  return (
    <div className="chart" ref={wrap}>
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={name}>
        <g className="grid">
          {ticks(min, max).map((t) => (
            <line key={t} x1={pad.l} x2={W - pad.r} y1={y(t)} y2={y(t)} />
          ))}
        </g>
        <g className="axis">
          {ticks(min, max).map((t) => (
            <text key={t} x={pad.l - 8} y={y(t) + 4} textAnchor="end">
              {compact(t)}
            </text>
          ))}
          {points.map((p, i) =>
            i % labelEvery === 0 ? (
              <text key={i} x={x(i)} y={H - 8} textAnchor="middle">
                {p.label}
              </text>
            ) : null,
          )}
        </g>
        {min < 0 && <line x1={pad.l} x2={W - pad.r} y1={y(0)} y2={y(0)} stroke="var(--ink-4)" />}
        <path d={area} fill={color} opacity={0.1} />
        <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" />
        {idx !== null && (
          <g>
            <line x1={x(idx)} x2={x(idx)} y1={pad.t} y2={pad.t + ih} stroke="var(--ink-3)" strokeWidth={1} />
            <circle cx={x(idx)} cy={y(points[idx].value)} r={5} fill={color} stroke="var(--card)" strokeWidth={2} />
          </g>
        )}
        <rect x={pad.l} y={pad.t} width={iw} height={ih} fill="transparent" onMouseMove={onMove} onMouseLeave={() => setIdx(null)} />
      </svg>
      {idx !== null && tipPos && (
        <div className="chart-tip" style={{ left: tipPos.x, top: tipPos.y }}>
          <div className="muted">{points[idx].label}</div>
          <div className="v">{format(points[idx].value)}</div>
        </div>
      )}
    </div>
  );
}

// ——— Mini-courbe pour les tuiles ———
export function Sparkline({ values, color = "var(--ink)", label, width = 120 }: { values: number[]; color?: string; label: string; width?: number }) {
  const W = width;
  const H = 32;
  if (values.length < 2) return null;
  const max = Math.max(...values);
  const min = Math.min(...values);
  const span = max - min || 1;
  const x = (i: number) => (i / (values.length - 1)) * (W - 4) + 2;
  const y = (v: number) => H - 3 - ((v - min) / span) * (H - 6);
  const d = values.map((v, i) => `${i ? "L" : "M"}${x(i)},${y(v)}`).join(" ");
  return (
    <svg width={W} height={H} viewBox={`0 0 ${W} ${H}`} role="img" aria-label={label} style={{ marginLeft: "auto", flex: "0 0 auto" }}>
      <path d={d} fill="none" stroke={color} strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={x(values.length - 1)} cy={y(values[values.length - 1])} r={3.5} fill={color} />
    </svg>
  );
}

// ——— Barres horizontales (classements) ———
export function HBars({ items, color = "var(--series-1)", format }: { items: { label: string; value: number; href?: string }[]; color?: string; format: (v: number) => string }) {
  const max = Math.max(1, ...items.map((i) => i.value));
  return (
    <div>
      {items.map((it) => (
        <div key={it.label} className="hbar" title={`${it.label} : ${format(it.value)}`}>
          <span className="ellipsis">{it.href ? <a href={it.href}>{it.label}</a> : it.label}</span>
          <span className="hbar-track">
            <span className="hbar-fill" style={{ width: `${(Math.max(0, it.value) / max) * 100}%`, background: color, display: "block" }} />
          </span>
          <span className="num strong small">{format(it.value)}</span>
        </div>
      ))}
    </div>
  );
}

// ——— Carte graphique avec bascule Graphique / Tableau ———
export function ChartCard({ title, subtitle, chart, table, actions }: { title: string; subtitle?: string; chart: ReactNode; table: { head: string[]; rows: (string | number)[][] }; actions?: ReactNode }) {
  const [mode, setMode] = useState<"chart" | "table">("chart");
  return (
    <section className="card">
      <div className="card-head">
        <div className="grow">
          <h3>{title}</h3>
          {subtitle && <div className="muted small">{subtitle}</div>}
        </div>
        {actions}
        <div className="segmented">
          <button className={mode === "chart" ? "on" : ""} onClick={() => setMode("chart")} aria-label="Vue graphique">
            <Icon name="bar-chart-3" size={13} />
          </button>
          <button className={mode === "table" ? "on" : ""} onClick={() => setMode("table")} aria-label="Vue tableau">
            <Icon name="table" size={13} />
          </button>
        </div>
      </div>
      <div className="card-body">
        {mode === "chart" ? (
          chart
        ) : (
          <div className="table-wrap" style={{ maxHeight: 320, overflowY: "auto" }}>
            <table className="table compact static">
              <thead>
                <tr>
                  {table.head.map((h, i) => (
                    <th key={h} className={i ? "num" : ""}>
                      {h}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {table.rows.map((r, i) => (
                  <tr key={i}>
                    {r.map((c, j) => (
                      <td key={j} className={j ? "num" : ""}>
                        {c}
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  );
}
