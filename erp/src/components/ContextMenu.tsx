"use client";
// Menu contextuel unique (clic droit) : positionné dans la fenêtre, navigable au clavier, sous-menus au survol.
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useUI, type MenuItem } from "@/lib/ui";
import Icon from "./Icon";

function MenuList({ items, onDone, title, style, depth = 0 }: { items: MenuItem[]; onDone: () => void; title?: string; style?: React.CSSProperties; depth?: number }) {
  const ref = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState<number | null>(null);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState<React.CSSProperties>(style || {});
  const enabled = items.map((it, i) => (!it.separator && !it.disabled ? i : -1)).filter((i) => i >= 0);

  // Garde le menu à l'intérieur de la fenêtre.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    const next: React.CSSProperties = { ...style };
    if (r.right > window.innerWidth - 8) next.left = Math.max(8, Number(style?.left || 0) - (r.right - window.innerWidth) - 12);
    if (r.bottom > window.innerHeight - 8) next.top = Math.max(8, window.innerHeight - r.height - 8);
    setPos(next);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (depth) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        const idx = enabled.indexOf(active);
        const next = e.key === "ArrowDown" ? enabled[(idx + 1) % enabled.length] : enabled[(idx - 1 + enabled.length) % enabled.length];
        setActive(next ?? -1);
      } else if (e.key === "Enter" && active >= 0) {
        e.preventDefault();
        const it = items[active];
        if (it.children) setOpen(active);
        else {
          onDone();
          void it.run?.();
        }
      } else if (e.key === "ArrowRight" && active >= 0 && items[active].children) setOpen(active);
      else if (e.key === "ArrowLeft") setOpen(null);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [active, enabled, items, onDone, depth]);

  return (
    <div className="ctx" ref={ref} style={pos} role="menu" onContextMenu={(e) => e.preventDefault()}>
      {title && <div className="ctx-title ellipsis">{title}</div>}
      {items.map((it, i) =>
        it.separator ? (
          <div key={i} className="ctx-sep" />
        ) : (
          <div key={i} className="ctx-wrap" onMouseEnter={() => (setActive(i), setOpen(it.children ? i : null))}>
            <button
              role="menuitem"
              className={`ctx-item ${it.danger ? "danger" : ""} ${active === i ? "on" : ""}`}
              disabled={it.disabled}
              onClick={() => {
                if (it.children) return setOpen(i);
                onDone();
                void it.run?.();
              }}
            >
              <span className="ctx-ic">{it.icon && <Icon name={it.icon} size={15} />}</span>
              <span className="grow ellipsis">{it.label}</span>
              {it.hint && <span className="ctx-hint">{it.hint}</span>}
              {it.children && <Icon name="chevron-right" size={13} className="faint" />}
            </button>
            {open === i && it.children && (
              <MenuList items={it.children} onDone={onDone} depth={depth + 1} style={{ position: "absolute", left: "100%", top: -6 }} />
            )}
          </div>
        ),
      )}
    </div>
  );
}

export default function ContextMenu() {
  const menu = useUI((s) => s.menu);
  const close = useUI((s) => s.closeMenu);
  useEffect(() => {
    if (!menu) return;
    const onDown = (e: MouseEvent) => {
      if (!(e.target as HTMLElement).closest?.(".ctx")) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && close();
    const t = setTimeout(() => {
      window.addEventListener("mousedown", onDown);
      window.addEventListener("scroll", close, true);
      window.addEventListener("resize", close);
    }, 0);
    window.addEventListener("keydown", onKey);
    return () => {
      clearTimeout(t);
      window.removeEventListener("mousedown", onDown);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
      window.removeEventListener("keydown", onKey);
    };
  }, [menu, close]);
  if (!menu) return null;
  return (
    <div className="ctx-layer">
      <MenuList key={`${menu.x}-${menu.y}`} items={menu.items} title={menu.title} onDone={close} style={{ position: "fixed", left: menu.x, top: menu.y }} />
    </div>
  );
}
