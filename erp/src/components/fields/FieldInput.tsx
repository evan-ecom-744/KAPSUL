"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import type { DocLine, FieldDef, Rec } from "@/lib/types";
import { getCollection } from "@/lib/schema";
import { db, useList, useView } from "@/lib/store";
import { norm, parseNumber } from "@/lib/format";
import { quickCreateData, recordTitle } from "@/lib/coerce";
import { toast } from "@/lib/ui";
import Icon from "../Icon";
import LinesEditor from "./LinesEditor";

// ——— Nombre (accepte la virgule) ———
export function NumberInput({
  value,
  onChange,
  suffix,
  placeholder,
  readOnly,
  autoFocus,
  className = "",
  ariaLabel,
}: {
  value: unknown;
  onChange: (v: number | undefined) => void;
  suffix?: string;
  placeholder?: string;
  readOnly?: boolean;
  autoFocus?: boolean;
  className?: string;
  ariaLabel?: string;
}) {
  const fmt = (v: unknown) => (v === undefined || v === null || v === "" || (typeof v === "number" && isNaN(v)) ? "" : String(v).replace(".", ","));
  const [text, setText] = useState(fmt(value));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(fmt(value));
  }, [value]);
  const input = (
    <input
      className={`input num ${className}`}
      inputMode="decimal"
      aria-label={ariaLabel}
      value={text}
      readOnly={readOnly}
      placeholder={placeholder}
      autoFocus={autoFocus}
      onFocus={() => (focused.current = true)}
      onBlur={() => {
        focused.current = false;
        setText(fmt(value));
      }}
      onChange={(e) => {
        const t = e.target.value;
        setText(t);
        if (t.trim() === "" || t.trim() === "-") onChange(undefined);
        else {
          const n = parseNumber(t);
          if (!isNaN(n)) onChange(n);
        }
      }}
    />
  );
  if (!suffix) return input;
  return (
    <div className="input-affix">
      {input}
      <span className="affix">{suffix}</span>
    </div>
  );
}

// ——— Relation (liste déroulante cherchable + création rapide) ———
export function RelationInput({
  relation,
  value,
  onChange,
  placeholder,
  filter,
  readOnly,
  autoFocus,
  onPick,
  ariaLabel,
}: {
  relation: string;
  value: string | undefined;
  onChange: (id: string | undefined) => void;
  placeholder?: string;
  filter?: (r: Rec) => boolean;
  readOnly?: boolean;
  autoFocus?: boolean;
  onPick?: (r: Rec) => void;
  ariaLabel?: string;
}) {
  const view = useView();
  const list = useList(relation);
  const def = getCollection(relation);
  const current = value ? view.get(relation, value) : undefined;
  const [q, setQ] = useState("");
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const boxRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const close = (e: MouseEvent) => {
      if (boxRef.current && !boxRef.current.contains(e.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", close);
    return () => document.removeEventListener("mousedown", close);
  }, [open]);

  const matches = useMemo(() => {
    if (!open) return [];
    const n = norm(q);
    const base = filter ? list.filter(filter) : list;
    const scored = base
      .map((r) => {
        const t = recordTitle(relation, r, view);
        const hay = norm(`${t} ${def?.subtitle?.(r, view) ?? ""} ${r.ref ?? ""} ${r.number ?? ""}`);
        return { r, t, hit: !n || hay.includes(n), starts: n && norm(t).startsWith(n) };
      })
      .filter((x) => x.hit);
    scored.sort((a, b) => Number(!!b.starts) - Number(!!a.starts) || a.t.localeCompare(b.t, "fr"));
    return scored.slice(0, 40);
  }, [open, q, list, filter, relation, view, def]);

  const canCreate = q.trim().length > 1 && !matches.some((m) => norm(m.t) === norm(q)) && quickCreateData(relation, q) !== null;

  const pick = (r: Rec) => {
    onChange(r.id);
    onPick?.(r);
    setQ("");
    setOpen(false);
  };
  const create = () => {
    const data = quickCreateData(relation, q);
    if (!data) return;
    const r = db.create(relation, data);
    toast(`${def?.singular ?? "Fiche"} « ${recordTitle(relation, r, db.view())} » créé(e)`, "success");
    pick(r);
  };

  const shown = open ? q : current ? recordTitle(relation, current, view) : "";
  return (
    <div className="combo" ref={boxRef}>
      <div className="combo-value">
        <input
          className="input"
          aria-label={ariaLabel}
          role="combobox"
          aria-expanded={open}
          aria-autocomplete="list"
          value={shown}
          placeholder={placeholder || `Choisir ${def?.feminine ? "une" : "un"} ${def?.singular ?? ""}…`}
          readOnly={readOnly}
          autoFocus={autoFocus}
          onFocus={() => !readOnly && (setOpen(true), setQ(""), setActive(0))}
          onChange={(e) => {
            setQ(e.target.value);
            setOpen(true);
            setActive(0);
          }}
          onKeyDown={(e) => {
            if (!open) return;
            const total = matches.length + (canCreate ? 1 : 0);
            if (e.key === "ArrowDown") {
              e.preventDefault();
              setActive((a) => Math.min(a + 1, total - 1));
            } else if (e.key === "ArrowUp") {
              e.preventDefault();
              setActive((a) => Math.max(a - 1, 0));
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (active < matches.length) pick(matches[active].r);
              else if (canCreate) create();
            } else if (e.key === "Escape") {
              setOpen(false);
            } else if (e.key === "Tab") setOpen(false);
          }}
        />
        <div className="combo-tools">
          {current && (
            <Link className="btn" href={`/${relation}/${current.id}`} title="Ouvrir la fiche" tabIndex={-1}>
              <Icon name="arrow-up-right" size={14} />
            </Link>
          )}
          {current && !readOnly && (
            <button type="button" className="btn" title="Vider" tabIndex={-1} onClick={() => onChange(undefined)}>
              <Icon name="x" size={14} />
            </button>
          )}
        </div>
      </div>
      {open && (
        <div className="combo-menu" role="listbox">
          {matches.map((m, i) => (
            <button
              type="button"
              key={m.r.id}
              className={`combo-item ${i === active ? "active" : ""}`}
              onMouseEnter={() => setActive(i)}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => pick(m.r)}
            >
              <span className="ellipsis">{m.t}</span>
              <span className="sub">{def?.subtitle?.(m.r, view)}</span>
            </button>
          ))}
          {!matches.length && !canCreate && <div className="combo-item muted">Aucun résultat</div>}
          {canCreate && (
            <button
              type="button"
              className={`combo-item create ${active === matches.length ? "active" : ""}`}
              onMouseDown={(e) => e.preventDefault()}
              onClick={create}
            >
              <Icon name="plus" size={14} /> Créer « {q.trim()} »
            </button>
          )}
        </div>
      )}
    </div>
  );
}

// ——— Étiquettes ———
function TagsInput({ value, onChange, ariaLabel }: { value: unknown; onChange: (v: string[]) => void; ariaLabel?: string }) {
  const tags = Array.isArray(value) ? (value as string[]) : [];
  const [t, setT] = useState("");
  const add = () => {
    const v = t.trim().replace(/,$/, "");
    if (v && !tags.includes(v)) onChange([...tags, v]);
    setT("");
  };
  return (
    <div className="input row wrap gap-4" style={{ height: "auto", minHeight: 38, padding: "5px 8px" }}>
      {tags.map((x) => (
        <span key={x} className="tag">
          {x}
          <button type="button" className="btn-ghost" style={{ border: 0, background: "none", padding: "0 0 0 4px" }} onClick={() => onChange(tags.filter((y) => y !== x))} aria-label={`Retirer ${x}`}>
            ×
          </button>
        </span>
      ))}
      <input
        aria-label={ariaLabel}
        value={t}
        onChange={(e) => setT(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" || e.key === ",") {
            e.preventDefault();
            add();
          } else if (e.key === "Backspace" && !t && tags.length) onChange(tags.slice(0, -1));
        }}
        onBlur={add}
        placeholder={tags.length ? "" : "Ajouter…"}
        style={{ border: 0, outline: "none", flex: 1, minWidth: 80, background: "transparent", height: 26 }}
      />
    </div>
  );
}

export function Stars({ value, onChange }: { value: number; onChange?: (v: number) => void }) {
  return (
    <span className="stars">
      {[1, 2, 3, 4, 5].map((i) => (
        <button type="button" key={i} className={i <= value ? "on" : ""} onClick={() => onChange?.(i === value ? 0 : i)} disabled={!onChange} aria-label={`${i} étoile(s)`}>
          <Icon name="star" size={16} />
        </button>
      ))}
    </span>
  );
}

export function Switch({ checked, onChange, label, ariaLabel }: { checked: boolean; onChange: (v: boolean) => void; label?: string; ariaLabel?: string }) {
  return (
    <label className="check">
      <span className={`switch ${checked ? "on" : ""}`} role="switch" aria-checked={checked} aria-label={ariaLabel || label} tabIndex={0} onKeyDown={(e) => (e.key === " " || e.key === "Enter") && (e.preventDefault(), onChange(!checked))} onClick={() => onChange(!checked)} />
      {label && <span>{label}</span>}
    </label>
  );
}

// ——— Champ générique ———
export function FieldInput({
  field,
  value,
  onChange,
  record,
  autoFocus,
  priceSource,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
  record?: Record<string, unknown>;
  autoFocus?: boolean;
  priceSource?: "salePrice" | "purchasePrice";
}) {
  const ro = !!field.readonly;
  const al = field.label;
  switch (field.type) {
    case "textarea":
      return <textarea className="textarea" aria-label={al} value={(value as string) ?? ""} placeholder={field.placeholder} readOnly={ro} onChange={(e) => onChange(e.target.value)} />;
    case "number":
      return <NumberInput ariaLabel={al} value={value} onChange={onChange} readOnly={ro} placeholder={field.placeholder} suffix={field.suffix} autoFocus={autoFocus} />;
    case "money":
      return <NumberInput ariaLabel={al} value={value} onChange={onChange} readOnly={ro} placeholder={field.placeholder} suffix="€" autoFocus={autoFocus} />;
    case "percent":
      return <NumberInput ariaLabel={al} value={value} onChange={onChange} readOnly={ro} suffix="%" />;
    case "hours":
      return <NumberInput ariaLabel={al} value={value} onChange={onChange} readOnly={ro} suffix="h" />;
    case "date":
      return <input className="input" aria-label={al} type="date" value={(value as string) ?? ""} readOnly={ro} onChange={(e) => onChange(e.target.value)} />;
    case "time":
      return <input className="input" aria-label={al} type="time" value={(value as string) ?? ""} readOnly={ro} onChange={(e) => onChange(e.target.value)} />;
    case "select":
      return (
        <select
          className="select"
          aria-label={al}
          value={value === undefined || value === null ? "" : String(value)}
          disabled={ro}
          onChange={(e) => {
            const v = e.target.value;
            onChange(v === "" ? undefined : field.numeric ? Number(v) : v);
          }}
        >
          {(!field.required || value === undefined || value === "") && <option value="">—</option>}
          {field.options?.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      );
    case "relation":
      return (
        <RelationInput
          relation={field.relation!}
          ariaLabel={al}
          value={value as string | undefined}
          onChange={onChange}
          filter={field.relationFilter}
          readOnly={ro}
          placeholder={field.placeholder}
          autoFocus={autoFocus}
        />
      );
    case "boolean":
      return <Switch checked={!!value} onChange={onChange} label={value ? "Oui" : "Non"} ariaLabel={al} />;
    case "tags":
      return <TagsInput value={value} onChange={onChange} ariaLabel={al} />;
    case "rating":
      return (
        <div className="check">
          <Stars value={Number(value) || 0} onChange={ro ? undefined : onChange} />
        </div>
      );
    case "lines":
    case "components":
      return (
        <LinesEditor
          value={(value as DocLine[]) || []}
          onChange={onChange}
          mode={field.type}
          priceSource={priceSource || "salePrice"}
          readOnly={ro || (record?.status !== undefined && ["payee", "annulee"].includes(String(record?.status)))}
        />
      );
    case "email":
      return <input className="input" aria-label={al} type="email" value={(value as string) ?? ""} placeholder={field.placeholder} readOnly={ro} onChange={(e) => onChange(e.target.value)} />;
    case "phone":
      return <input className="input" aria-label={al} type="tel" value={(value as string) ?? ""} placeholder={field.placeholder} readOnly={ro} onChange={(e) => onChange(e.target.value)} />;
    case "url":
      return <input className="input" aria-label={al} type="url" value={(value as string) ?? ""} placeholder={field.placeholder || "https://"} readOnly={ro} onChange={(e) => onChange(e.target.value)} />;
    default:
      return <input className="input" aria-label={al} value={(value as string) ?? ""} placeholder={field.placeholder} readOnly={ro} autoFocus={autoFocus} onChange={(e) => onChange(e.target.value)} />;
  }
}

export function FieldBlock({
  field,
  value,
  onChange,
  record,
  error,
  priceSource,
}: {
  field: FieldDef;
  value: unknown;
  onChange: (v: unknown) => void;
  record?: Record<string, unknown>;
  error?: boolean;
  priceSource?: "salePrice" | "purchasePrice";
}) {
  return (
    <div className={`field span-${field.span || 3}`}>
      {field.type !== "lines" && field.type !== "components" && (
        <label className="field-label">
          {field.label}
          {field.required && <span className="req">*</span>}
        </label>
      )}
      <FieldInput field={field} value={value} onChange={onChange} record={record} priceSource={priceSource} />
      {error && <span className="field-help" style={{ color: "var(--bad-ink)" }}>Champ obligatoire</span>}
      {!error && field.help && <span className="field-help">{field.help}</span>}
    </div>
  );
}
