// Personnalisation (mode Studio) : champs ajoutés, ordre, libellés, largeurs, champs masqués, colonnes.
import type { CollectionDef, CustomField, FieldDef, FormLayout } from "./types";
import { useDB } from "./store";

export function layoutOf(coll: string): FormLayout {
  return useDB.getState().custom.layout[coll] || {};
}

export function customFieldsOf(coll: string): CustomField[] {
  return useDB.getState().custom.fields[coll] || [];
}

function toFieldDef(c: CustomField): FieldDef {
  return {
    key: c.key,
    label: c.label,
    type: c.type,
    options: c.options,
    section: c.section || "Champs personnalisés",
    span: c.span || (c.type === "textarea" ? 6 : c.type === "text" || c.type === "email" || c.type === "phone" ? 3 : 2),
    numeric: c.type === "select" ? false : undefined,
  };
}

/** Champs de la collection après personnalisation (sans les masquer : voir isHiddenInForm). */
export function effectiveFields(def: CollectionDef, custom = useDB.getState().custom): FieldDef[] {
  const lay = custom.layout[def.key] || {};
  const extra = (custom.fields[def.key] || []).map(toFieldDef);
  let fields = [...def.fields, ...extra].map((f) => {
    const label = lay.labels?.[f.key];
    const span = lay.spans?.[f.key];
    const section = lay.sections?.[f.key];
    if (!label && !span && !section) return f;
    return { ...f, label: label || f.label, span: span || f.span, section: section || f.section };
  });
  if (lay.order?.length) {
    const idx = new Map(lay.order.map((k, i) => [k, i]));
    const base = new Map(fields.map((f, i) => [f.key, i]));
    fields = [...fields].sort((a, b) => (idx.get(a.key) ?? 10000 + base.get(a.key)!) - (idx.get(b.key) ?? 10000 + base.get(b.key)!));
  }
  return fields;
}

export function isHiddenInForm(coll: string, key: string, custom = useDB.getState().custom): boolean {
  return !!custom.layout[coll]?.hidden?.includes(key);
}

export function listColumns(def: CollectionDef, custom = useDB.getState().custom): string[] {
  const cols = custom.layout[def.key]?.columns;
  if (!cols?.length) return def.columns;
  const keys = new Set(effectiveFields(def, custom).map((f) => f.key));
  const ok = cols.filter((k) => keys.has(k));
  return ok.length ? ok : def.columns;
}

export function updateLayout(coll: string, fn: (l: FormLayout) => FormLayout) {
  useDB.setState((s) => ({ custom: { ...s.custom, layout: { ...s.custom.layout, [coll]: fn(s.custom.layout[coll] || {}) } } }));
}

export function addCustomField(coll: string, f: Omit<CustomField, "key">): string {
  const base = f.label
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "_")
    .replace(/^_|_$/g, "")
    .slice(0, 24) || "champ";
  const existing = new Set([...(useDB.getState().custom.fields[coll] || []).map((x) => x.key)]);
  let key = `x_${base}`;
  let i = 2;
  while (existing.has(key)) key = `x_${base}_${i++}`;
  useDB.setState((s) => ({ custom: { ...s.custom, fields: { ...s.custom.fields, [coll]: [...(s.custom.fields[coll] || []), { ...f, key }] } } }));
  return key;
}

export function removeCustomField(coll: string, key: string) {
  useDB.setState((s) => ({ custom: { ...s.custom, fields: { ...s.custom.fields, [coll]: (s.custom.fields[coll] || []).filter((x) => x.key !== key) } } }));
}

export function resetLayout(coll: string) {
  useDB.setState((s) => {
    const layout = { ...s.custom.layout };
    delete layout[coll];
    return { custom: { ...s.custom, layout } };
  });
}
