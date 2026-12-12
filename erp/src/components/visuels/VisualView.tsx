"use client";
// Rendu d'un visuel (SVG maison, sans bibliothèque) : histogrammes, courbes, secteurs, jauges, tableaux…
// Survol = info-bulle ; clic sur une valeur = filtrage croisé des autres visuels.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import type { VisualSpec } from "@/lib/types";
import { useDB, useView } from "@/lib/store";
import { evaluate, fmtValue, PALETTES, vtable, type Cross, type VResult } from "@/lib/visuals";

interface Props {
  spec: VisualSpec;
  crosses?: Cross[];
  /** Valeur sélectionnée par clic (pour la mettre en avant). */
  selected?: string | null;
  onPick?: (catKey: string | null) => void;
  compact?: boolean;
}

function niceMax(v: number): number {
  if (v <= 0) return 1;
  const p = Math.pow(10, Math.floor(Math.log10(v)));
  const n = v / p;
  return (n <= 1 ? 1 : n <= 2 ? 2 : n <= 2.5 ? 2.5 : n <= 5 ? 5 : 10) * p;
}

function useSize<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [size, setSize] = useState({ w: 300, h: 200 });
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const ro = new ResizeObserver(([e]) => setSize({ w: Math.max(80, e.contentRect.width), h: Math.max(60, e.contentRect.height) }));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, size] as const;
}

export default function VisualView({ spec, crosses = [], selected = null, onPick, compact }: Props) {
  const view = useView();
  const custom = useDB((s) => s.custom);
  const res = useMemo(() => evaluate(spec, view, spec.type === "slicer" ? crosses.filter((c) => c.field !== spec.category) : crosses, custom), [spec, view, crosses, custom]);
  const [ref, size] = useSize<HTMLDivElement>();
  const [tip, setTip] = useState<{ x: number; y: number; title: string; lines: string[] } | null>(null);
  const colors = PALETTES[spec.palette || "nova"] || PALETTES.nova;
  const showTip = (e: React.MouseEvent, title: string, lines: string[]) => {
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    setTip({ x: Math.min(e.clientX - r.left + 12, r.width - 170), y: Math.max(0, e.clientY - r.top - 10), title, lines });
  };
  const hide = () => setTip(null);
  useEffect(() => hide(), [spec]);

  const fmt = (v: number, i = 0, c = true) => fmtValue(v, !!res.money[i] || !!res.money[0], c);
  const pick = (k: string) => onPick?.(selected === k ? null : k);
  const dim = (k: string) => (selected && selected !== k ? 0.32 : 1);

  let body: React.ReactNode = null;
  const { w, h } = size;
  const t = spec.type;
  const needsCat = !["card", "gauge", "text"].includes(t);

  if (t === "text") {
    body = (
      <div className="vz-text">
        {(spec.text || "Double-cliquez pour écrire un texte dans le volet Format.").split("\n").map((l, i) => (
          <p key={i}>{l}</p>
        ))}
      </div>
    );
  } else if (needsCat && !spec.category && t !== "table") {
    body = <Hint text="Ajoutez un champ dans « Axe / Catégorie »." />;
  } else if (res.empty && t !== "slicer") {
    body = <Hint text={vtable(spec.table, custom) ? "Aucune donnée pour ces filtres." : "Table introuvable."} />;
  } else if (t === "card") {
    body = (
      <div className="vz-card">
        <div className="vz-card-v">{fmt(res.total, 0, false)}</div>
        <div className="vz-card-l">{res.series[0]?.name}</div>
        {crosses.length > 0 && <div className="vz-card-f">filtré</div>}
      </div>
    );
  } else if (t === "gauge") {
    const target = spec.target || niceMax(res.total * 1.2);
    const ratio = Math.max(0, Math.min(1, res.total / target));
    const cx = w / 2,
      cy = h * 0.72,
      R = Math.max(20, Math.min(w / 2 - 12, h * 0.62));
    const arc = (a0: number, a1: number) => {
      const p = (a: number) => [cx + Math.cos(Math.PI * (1 - a)) * R, cy - Math.sin(Math.PI * (1 - a)) * R];
      const [x0, y0] = p(a0),
        [x1, y1] = p(a1);
      return `M${x0},${y0} A${R},${R} 0 0 1 ${x1},${y1}`;
    };
    body = (
      <svg width={w} height={h} role="img" aria-label={`${spec.title} : ${fmt(res.total)} sur ${fmt(target)}`}>
        <path d={arc(0, 1)} stroke="var(--bar-bg)" strokeWidth={Math.max(10, R * 0.2)} fill="none" strokeLinecap="round" />
        {ratio > 0.005 && <path d={arc(0, ratio)} stroke={colors[0]} strokeWidth={Math.max(10, R * 0.2)} fill="none" strokeLinecap="round" />}
        <text x={cx} y={cy - 6} textAnchor="middle" className="vz-gauge-v">
          {fmt(res.total)}
        </text>
        <text x={cx} y={cy + 14} textAnchor="middle" className="vz-axis">
          {Math.round(ratio * 100)} % de l&apos;objectif ({fmt(target)})
        </text>
      </svg>
    );
  } else if (t === "slicer") {
    body = (
      <div className="vz-slicer">
        <button className={`vz-sl ${!selected ? "on" : ""}`} onClick={() => onPick?.(null)}>
          Tout
        </button>
        {res.cats.map((c, i) => (
          <button key={c.key} className={`vz-sl ${selected === c.key ? "on" : ""}`} onClick={() => pick(c.key)}>
            <span className="grow ellipsis">{c.label}</span>
            <span className="faint">{fmt(res.series[0]?.values[i] ?? 0)}</span>
          </button>
        ))}
      </div>
    );
  } else if (t === "table" || t === "matrix") {
    const totalOf = (si: number) => res.series[si].values.reduce((a, b) => a + b, 0);
    const maxV = Math.max(1, ...res.series.flatMap((s) => s.values));
    body = (
      <div className="vz-table-wrap">
        <table className="vz-table">
          <thead>
            <tr>
              <th>{spec.category ? vtable(spec.table, custom)?.fields.find((f) => f.key === spec.category)?.label : ""}</th>
              {res.series.map((s) => (
                <th key={s.key} className="num">
                  {s.name}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {res.cats.map((c, ci) => (
              <tr key={c.key} className={selected === c.key ? "on" : ""} onClick={() => pick(c.key)} style={{ opacity: dim(c.key) }}>
                <td>{c.label}</td>
                {res.series.map((s, si) => (
                  <td key={s.key} className="num" style={t === "matrix" ? { background: `color-mix(in srgb, ${colors[0]} ${Math.round((s.values[ci] / maxV) * 55)}%, transparent)` } : undefined}>
                    {fmt(s.values[ci], si, false)}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <td>Total</td>
              {res.series.map((s, si) => (
                <td key={s.key} className="num">
                  {fmt(totalOf(si), si, false)}
                </td>
              ))}
            </tr>
          </tfoot>
        </table>
      </div>
    );
  } else if (t === "pie" || t === "donut") {
    const vals = res.series[0]?.values || [];
    const sum = vals.reduce((a, b) => a + Math.max(0, b), 0) || 1;
    const legendW = spec.showLegend !== false && w > 300 ? Math.min(180, w * 0.42) : 0;
    const R = Math.max(20, Math.min((w - legendW) / 2 - 8, h / 2 - 8));
    const cx = (w - legendW) / 2,
      cy = h / 2;
    let a = -Math.PI / 2;
    const arcs = vals.map((v, i) => {
      const da = (Math.max(0, v) / sum) * Math.PI * 2;
      const a0 = a,
        a1 = a + da;
      a = a1;
      const large = da > Math.PI ? 1 : 0;
      const ri = t === "donut" ? R * 0.58 : 0;
      const p = (ang: number, r: number) => `${cx + Math.cos(ang) * r},${cy + Math.sin(ang) * r}`;
      const d = da >= Math.PI * 2 - 1e-6 ? `M${p(0, R)} A${R},${R} 0 1 1 ${p(Math.PI, R)} A${R},${R} 0 1 1 ${p(0, R)}` : ri ? `M${p(a0, R)} A${R},${R} 0 ${large} 1 ${p(a1, R)} L${p(a1, ri)} A${ri},${ri} 0 ${large} 0 ${p(a0, ri)} Z` : `M${cx},${cy} L${p(a0, R)} A${R},${R} 0 ${large} 1 ${p(a1, R)} Z`;
      return { d, i, mid: (a0 + a1) / 2, share: v / sum };
    });
    body = (
      <div className="vz-pie">
        <svg width={w - legendW} height={h} role="img" aria-label={spec.title}>
          {arcs.map((x) => (
            <path
              key={x.i}
              d={x.d}
              fill={colors[x.i % colors.length]}
              stroke="var(--card)"
              strokeWidth={2}
              opacity={dim(res.cats[x.i].key)}
              onMouseMove={(e) => showTip(e, res.cats[x.i].label, [`${fmt(vals[x.i], 0, false)} · ${Math.round(x.share * 100)} %`])}
              onMouseLeave={hide}
              onClick={() => pick(res.cats[x.i].key)}
              style={{ cursor: "pointer" }}
            />
          ))}
          {t === "donut" && (
            <>
              <text x={cx} y={cy - 2} textAnchor="middle" className="vz-gauge-v small">
                {fmt(sum)}
              </text>
              <text x={cx} y={cy + 14} textAnchor="middle" className="vz-axis">
                total
              </text>
            </>
          )}
        </svg>
        {legendW > 0 && (
          <ul className="vz-legend col">
            {res.cats.slice(0, 9).map((c, i) => (
              <li key={c.key} onClick={() => pick(c.key)} style={{ opacity: dim(c.key) }}>
                <i style={{ background: colors[i % colors.length] }} />
                <span className="grow ellipsis">{c.label}</span>
                <b>{Math.round((Math.max(0, vals[i]) / sum) * 100)} %</b>
              </li>
            ))}
            {res.cats.length > 9 && <li className="faint">+{res.cats.length - 9} autres</li>}
          </ul>
        )}
      </div>
    );
  } else if (t === "funnel") {
    const vals = res.series[0]?.values || [];
    const max = Math.max(1, ...vals);
    const rowH = Math.min(44, (h - 4) / Math.max(1, vals.length));
    body = (
      <svg width={w} height={h} role="img" aria-label={spec.title}>
        {vals.map((v, i) => {
          const bw = Math.max(4, ((w - 140) * v) / max);
          const x = 120 + (w - 140 - bw) / 2;
          return (
            <g key={i} onClick={() => pick(res.cats[i].key)} style={{ cursor: "pointer", opacity: dim(res.cats[i].key) }} onMouseMove={(e) => showTip(e, res.cats[i].label, [fmt(v, 0, false)])} onMouseLeave={hide}>
              <text x={112} y={i * rowH + rowH / 2 + 4} textAnchor="end" className="vz-axis">
                {res.cats[i].label.slice(0, 16)}
              </text>
              <rect x={x} y={i * rowH + 2} width={bw} height={rowH - 4} rx={4} fill={colors[0]} opacity={1 - i * (0.5 / Math.max(1, vals.length))} />
              {spec.showLabels !== false && (
                <text x={120 + (w - 140) / 2} y={i * rowH + rowH / 2 + 4} textAnchor="middle" className="vz-in">
                  {fmt(v)}
                </text>
              )}
            </g>
          );
        })}
      </svg>
    );
  } else if (t === "treemap") {
    const vals = res.series[0]?.values.map((v, i) => ({ v: Math.max(0, v), i })).filter((x) => x.v > 0) || [];
    const rects: { x: number; y: number; w: number; h: number; i: number }[] = [];
    const layout = (items: typeof vals, x: number, y: number, ww: number, hh: number) => {
      if (!items.length) return;
      if (items.length === 1) return void rects.push({ x, y, w: ww, h: hh, i: items[0].i });
      const total = items.reduce((s, it) => s + it.v, 0);
      let acc = 0,
        k = 0;
      while (k < items.length - 1 && acc + items[k].v < total / 2) acc += items[k++].v;
      if (k === 0) acc = items[k++].v;
      const r = acc / total;
      if (ww >= hh) {
        layout(items.slice(0, k), x, y, ww * r, hh);
        layout(items.slice(k), x + ww * r, y, ww * (1 - r), hh);
      } else {
        layout(items.slice(0, k), x, y, ww, hh * r);
        layout(items.slice(k), x, y + hh * r, ww, hh * (1 - r));
      }
    };
    layout(vals, 0, 0, w, h);
    body = (
      <svg width={w} height={h} role="img" aria-label={spec.title}>
        {rects.map((r) => (
          <g key={r.i} onClick={() => pick(res.cats[r.i].key)} style={{ cursor: "pointer", opacity: dim(res.cats[r.i].key) }} onMouseMove={(e) => showTip(e, res.cats[r.i].label, [fmt(res.series[0].values[r.i], 0, false)])} onMouseLeave={hide}>
            <rect x={r.x + 1} y={r.y + 1} width={Math.max(0, r.w - 2)} height={Math.max(0, r.h - 2)} rx={6} fill={colors[r.i % colors.length]} />
            {r.w > 54 && r.h > 30 && (
              <>
                <text x={r.x + 8} y={r.y + 18} className="vz-in left">
                  {res.cats[r.i].label.slice(0, Math.floor(r.w / 7))}
                </text>
                <text x={r.x + 8} y={r.y + 34} className="vz-in left light">
                  {fmt(res.series[0].values[r.i])}
                </text>
              </>
            )}
          </g>
        ))}
      </svg>
    );
  } else if (t === "scatter") {
    const xs = res.series[0]?.values || [],
      ys = res.series[1]?.values || [];
    if (!res.series[1]) body = <Hint text="Ajoutez une deuxième valeur (axe vertical)." />;
    else {
      const pad = { l: 46, r: 12, t: 10, b: 30 };
      const mx = niceMax(Math.max(...xs, 0)),
        my = niceMax(Math.max(...ys, 0));
      const X = (v: number) => pad.l + (v / mx) * (w - pad.l - pad.r),
        Y = (v: number) => h - pad.b - (v / my) * (h - pad.t - pad.b);
      body = (
        <svg width={w} height={h} role="img" aria-label={spec.title}>
          {[0, 0.5, 1].map((k) => (
            <g key={k}>
              <line x1={pad.l} x2={w - pad.r} y1={Y(my * k)} y2={Y(my * k)} className="vz-grid" />
              <text x={pad.l - 6} y={Y(my * k) + 4} textAnchor="end" className="vz-axis">
                {fmtValue(my * k, !!res.money[1], true)}
              </text>
              <text x={X(mx * k)} y={h - 10} textAnchor="middle" className="vz-axis">
                {fmtValue(mx * k, !!res.money[0], true)}
              </text>
            </g>
          ))}
          {xs.map((xv, i) => (
            <circle key={i} cx={X(xv)} cy={Y(ys[i])} r={6} fill={colors[0]} stroke="var(--card)" strokeWidth={2} opacity={dim(res.cats[i].key)} onClick={() => pick(res.cats[i].key)} onMouseMove={(e) => showTip(e, res.cats[i].label, [`${res.series[0].name} : ${fmtValue(xv, !!res.money[0])}`, `${res.series[1].name} : ${fmtValue(ys[i], !!res.money[1])}`])} onMouseLeave={hide} style={{ cursor: "pointer" }} />
          ))}
        </svg>
      );
    }
  } else if (t === "bar") {
    const s0 = res.series;
    const max = niceMax(Math.max(0, ...s0.flatMap((s) => s.values)));
    const labelW = Math.min(150, w * 0.34);
    const rowH = Math.min(34, Math.max(16, (h - 6) / Math.max(1, res.cats.length)));
    const bh = Math.max(6, (rowH - 6) / s0.length);
    body = (
      <svg width={w} height={Math.max(h, rowH * res.cats.length)} role="img" aria-label={spec.title}>
        {res.cats.map((c, i) => (
          <g key={c.key} style={{ cursor: "pointer", opacity: dim(c.key) }} onClick={() => pick(c.key)} onMouseMove={(e) => showTip(e, c.label, s0.map((s) => `${s.name} : ${fmt(s.values[i], 0, false)}`))} onMouseLeave={hide}>
            <rect x={0} y={i * rowH} width={w} height={rowH} fill="transparent" />
            <text x={labelW - 8} y={i * rowH + rowH / 2 + 4} textAnchor="end" className="vz-axis dark">
              {(() => {
                const n = Math.max(6, Math.floor((labelW - 12) / 6.4));
                return c.label.length > n ? c.label.slice(0, n - 1) + "…" : c.label;
              })()}
            </text>
            {s0.map((s, si) => {
              const bw = Math.max(0, ((w - labelW - 56) * Math.max(0, s.values[i])) / max);
              return (
                <g key={si}>
                  <rect x={labelW} y={i * rowH + 3 + si * bh} width={bw} height={bh - 2} rx={Math.min(4, bh / 2)} fill={colors[si % colors.length]} />
                  {spec.showLabels !== false && (
                    <text x={labelW + bw + 6} y={i * rowH + 3 + si * bh + bh / 2 + 3} className="vz-axis">
                      {fmt(s.values[i])}
                    </text>
                  )}
                </g>
              );
            })}
          </g>
        ))}
      </svg>
    );
  } else {
    // column, stacked, line, area
    const pad = { l: 50, r: 10, t: 12, b: 34 };
    const iw = w - pad.l - pad.r,
      ih = h - pad.t - pad.b;
    const stacked = t === "stacked";
    const n = res.cats.length;
    const sums = res.cats.map((_, i) => res.series.reduce((a, s) => a + Math.max(0, s.values[i]), 0));
    const max = niceMax(Math.max(0, ...(stacked ? sums : res.series.flatMap((s) => s.values))));
    const min = Math.min(0, ...res.series.flatMap((s) => s.values));
    const span = max - min || 1;
    const Y = (v: number) => pad.t + ih - ((v - min) / span) * ih;
    const band = iw / Math.max(1, n);
    const X = (i: number) => pad.l + band * i + band / 2;
    const ticks = [0, 0.25, 0.5, 0.75, 1].map((k) => min + span * k);
    const every = Math.max(1, Math.ceil(n / Math.max(1, Math.floor(iw / 58))));
    const gw = Math.min(46, band * 0.72);
    const bw = stacked || t !== "column" ? gw : Math.max(3, (gw - (res.series.length - 1) * 2) / res.series.length);
    body = (
      <svg width={w} height={h} role="img" aria-label={spec.title} onMouseLeave={hide}>
        {ticks.map((v, k) => (
          <g key={k}>
            <line x1={pad.l} x2={w - pad.r} y1={Y(v)} y2={Y(v)} className={v === 0 ? "vz-base" : "vz-grid"} />
            <text x={pad.l - 6} y={Y(v) + 4} textAnchor="end" className="vz-axis">
              {fmtValue(v, !!res.money[0], true)}
            </text>
          </g>
        ))}
        {res.cats.map((c, i) =>
          i % every === 0 ? (
            <text key={c.key} x={X(i)} y={h - 12} textAnchor="middle" className="vz-axis">
              {c.label.length > 12 ? c.label.slice(0, 11) + "…" : c.label}
            </text>
          ) : null,
        )}
        {(t === "column" || t === "stacked") &&
          res.cats.map((c, i) => {
            let acc = 0;
            return (
              <g key={c.key} style={{ opacity: dim(c.key), cursor: "pointer" }} onClick={() => pick(c.key)} onMouseMove={(e) => showTip(e, c.label, res.series.map((s) => `${s.name} : ${fmt(s.values[i], 0, false)}`))}>
                <rect x={X(i) - band / 2} y={pad.t} width={band} height={ih} fill="transparent" />
                {res.series.map((s, si) => {
                  const v = Math.max(0, s.values[i]);
                  if (stacked) {
                    const y0 = Y(acc),
                      y1 = Y(acc + v);
                    acc += v;
                    const top = si === res.series.length - 1 || res.series.slice(si + 1).every((x) => x.values[i] <= 0);
                    return <rect key={si} x={X(i) - bw / 2} y={y1} width={bw} height={Math.max(0, y0 - y1 - (si ? 2 : 0))} rx={top ? 4 : 0} fill={colors[si % colors.length]} />;
                  }
                  const x = X(i) - gw / 2 + si * (bw + 2);
                  const y = Y(Math.max(0, s.values[i])),
                    y0 = Y(Math.min(0, s.values[i]));
                  return <rect key={si} x={x} y={y} width={bw} height={Math.max(1, y0 - y)} rx={Math.min(4, bw / 2)} fill={colors[si % colors.length]} />;
                })}
                {spec.showLabels !== false && res.series.length === 1 && n <= 14 && band > 34 && (
                  <text x={X(i)} y={Y(Math.max(0, res.series[0].values[i])) - 5} textAnchor="middle" className="vz-axis dark">
                    {fmt(res.series[0].values[i])}
                  </text>
                )}
              </g>
            );
          })}
        {(t === "line" || t === "area") &&
          res.series.map((s, si) => {
            const pts = s.values.map((v, i) => [X(i), Y(v)]);
            const d = pts.map((p, i) => `${i ? "L" : "M"}${p[0]},${p[1]}`).join(" ");
            return (
              <g key={si}>
                {t === "area" && <path d={`${d} L${X(n - 1)},${Y(Math.max(0, min))} L${X(0)},${Y(Math.max(0, min))} Z`} fill={colors[si % colors.length]} opacity={0.18} />}
                <path d={d} fill="none" stroke={colors[si % colors.length]} strokeWidth={2} strokeLinejoin="round" />
                {n <= 40 &&
                  pts.map((p, i) => <circle key={i} cx={p[0]} cy={p[1]} r={4} fill={colors[si % colors.length]} stroke="var(--card)" strokeWidth={2} opacity={dim(res.cats[i].key)} />)}
              </g>
            );
          })}
        {(t === "line" || t === "area") &&
          res.cats.map((c, i) => (
            <rect
              key={c.key}
              x={X(i) - band / 2}
              y={pad.t}
              width={band}
              height={ih}
              fill="transparent"
              style={{ cursor: "pointer" }}
              onClick={() => pick(c.key)}
              onMouseMove={(e) => showTip(e, c.label, res.series.map((s) => `${s.name} : ${fmt(s.values[i], 0, false)}`))}
            />
          ))}
      </svg>
    );
  }

  const legend = res.series.length > 1 && spec.showLegend !== false && !["table", "matrix", "scatter", "pie", "donut", "card", "slicer"].includes(t);
  return (
    <div className={`vz ${compact ? "compact" : ""}`}>
      {legend && (
        <ul className="vz-legend row">
          {res.series.map((s, i) => (
            <li key={s.key}>
              <i style={{ background: colors[i % colors.length] }} />
              {s.name}
            </li>
          ))}
        </ul>
      )}
      <div className="vz-plot" ref={ref} onMouseLeave={hide}>
        {body}
        {tip && (
          <div className="vz-tip" style={{ left: tip.x, top: tip.y }}>
            <b>{tip.title}</b>
            {tip.lines.map((l, i) => (
              <div key={i}>{l}</div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

function Hint({ text }: { text: string }) {
  return <div className="vz-hint">{text}</div>;
}

export type { VResult };
