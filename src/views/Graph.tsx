import { useEffect, useRef, useState } from "react";
import { api, baseName, linkKey, stem } from "../lib/api";
import { useStore } from "../store";
import { useVault, ViewHeader } from "./common";
import { iconOf } from "../lib/icons";
import { buildGroups, communities, folderChain, Group, GroupMode, hull, mix, tagChain } from "../lib/graphGroups";
import { tx } from "../lib/i18n";

interface Node {
  id: string;
  label: string;
  kind: string;
  x: number;
  y: number;
  vx: number;
  vy: number;
  deg: number;
  fixed?: boolean;
}

const MODES: { id: GroupMode; label: string; title: string }[] = [
  { id: "ordner", label: tx("Ordner"), title: tx("Jeder Ordner ein Bereich, Unterordner liegen darin") },
  { id: "tags", label: "Tags", title: tx("Notizen mit demselben #tag") },
  { id: "links", label: tx("Themen"), title: tx("Was untereinander stark verlinkt ist") },
  { id: "aus", label: tx("Aus"), title: tx("Nur Verbindungen, keine Gruppen") },
];
const MODE_KEY = "prism.graphMode";

/** Rough radius a group needs, for keeping groups apart. */
const groupRadius = (g: { members: unknown[]; height: number }) => 30 + 24 * Math.sqrt(g.members.length) + g.height * 18;
const groupPad = (g: Group) => 20 + g.height * 16;

/** Visual map of notes and PDFs and the links between them. */
export function GraphView() {
  const files = useStore((s) => s.files);
  const revision = useStore((s) => s.revision);
  const theme = useStore((s) => s.theme);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [filter, setFilter] = useState("");
  const [orphans, setOrphans] = useState(true);
  const [mode, setMode] = useState<GroupMode>(() => (localStorage.getItem(MODE_KEY) as GroupMode) || "ordner");
  const [groups, setGroups] = useState<Group[]>([]);
  const [focus, setFocus] = useState<string | null>(null);
  const [built, setBuilt] = useState(0);
  const notes = useVault().notes;
  /** inner group of each node */
  const inner = useRef(new Map<string, Group>());
  const groupsRef = useRef<Group[]>([]);
  const focusRef = useRef<string | null>(null);
  const hoverGroup = useRef<string | null>(null);
  focusRef.current = focus;
  const autoFit = useRef(true);
  const sim = useRef<{ nodes: Node[]; edges: [Node, Node][]; byId: Map<string, Node> }>({ nodes: [], edges: [], byId: new Map() });
  const cam = useRef({ x: 0, y: 0, k: 1 });
  const alpha = useRef(1);
  const hover = useRef<Node | null>(null);
  const filterRef = useRef({ filter, orphans });
  filterRef.current = { filter, orphans };

  // ---------- build graph ----------
  useEffect(() => {
    let live = true;
    void api.allLinks().then((links) => {
      if (!live) return;
      const old = sim.current.byId;
      const byKey = new Map<string, string>();
      const items = files.filter((f) => f.kind === "note" || f.kind === "pdf");
      for (const f of items) byKey.set(f.kind === "note" ? linkKey(f.path) : baseName(f.path).toLowerCase(), f.path);
      const nodes: Node[] = items.map((f) => {
        const prev = old.get(f.path);
        const a = Math.random() * Math.PI * 2;
        const r = 80 + Math.random() * 220;
        return prev
          ? { ...prev, deg: 0, kind: f.kind }
          : { id: f.path, label: f.kind === "note" ? stem(f.path) : baseName(f.path), kind: f.kind, x: Math.cos(a) * r, y: Math.sin(a) * r, vx: 0, vy: 0, deg: 0 };
      });
      const byId = new Map(nodes.map((n) => [n.id, n]));
      const edges: [Node, Node][] = [];
      const seen = new Set<string>();
      for (const l of links) {
        const a = byId.get(l.src);
        const dst = byKey.get(l.dst) ?? byKey.get(l.dst.replace(/\.md$/, ""));
        const b = dst ? byId.get(dst) : undefined;
        if (!a || !b || a === b) continue;
        const k = a.id < b.id ? a.id + "|" + b.id : b.id + "|" + a.id;
        if (seen.has(k)) continue;
        seen.add(k);
        edges.push([a, b]);
        a.deg++;
        b.deg++;
      }
      sim.current = { nodes, edges, byId };
      setBuilt((b) => b + 1);
      alpha.current = Math.max(alpha.current, old.size ? 0.3 : 1);
    });
    return () => {
      live = false;
    };
  }, [files, revision]);

  // ---------- groups ----------
  useEffect(() => {
    const { nodes, edges } = sim.current;
    const chains = new Map<string, string[]>();
    let label = (key: string) => key.split("/").pop()!;
    if (mode === "ordner") for (const n of nodes) chains.set(n.id, folderChain(n.id));
    if (mode === "tags") {
      const count = new Map<string, number>();
      for (const n of notes) n.tags.forEach((t) => count.set(t, (count.get(t) ?? 0) + 1));
      for (const n of notes) chains.set(n.path, tagChain(n.tags, count));
      label = (key) => "#" + key;
    }
    if (mode === "links") {
      for (const [id, hub] of communities(nodes, edges)) chains.set(id, ["c:" + hub]);
      const byId = sim.current.byId;
      label = (key) => byId.get(key.slice(2))?.label ?? "";
    }
    const list = buildGroups(nodes, chains, label);
    const byKey = new Map(list.map((g) => [g.key, g]));
    inner.current = new Map();
    for (const n of nodes) {
      const g = byKey.get(chains.get(n.id)?.at(-1) ?? "");
      if (g) inner.current.set(n.id, g);
    }
    const sig = (l: Group[]) => l.map((g) => g.key + ":" + g.members.map((n) => n.id).join()).join("|");
    if (sig(list) !== sig(groupsRef.current)) alpha.current = Math.max(alpha.current, 0.6);
    groupsRef.current = list;
    setGroups(list);
  }, [mode, built, notes]);

  const chooseMode = (m: GroupMode) => {
    localStorage.setItem(MODE_KEY, m);
    setMode(m);
    setFocus(null);
    hoverGroup.current = null;
    alpha.current = 1;
    autoFit.current = true;
  };

  /** Move and zoom so that the given nodes fill the view. */
  const fitTo = (list: { x: number; y: number }[]) => {
    const el = canvas.current;
    if (!el || !list.length) return;
    const xs = list.map((n) => n.x);
    const ys = list.map((n) => n.y);
    const [x0, x1, y0, y1] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const k = Math.min(1.6, Math.max(0.15, Math.min(el.clientWidth / (x1 - x0 + 170), el.clientHeight / (y1 - y0 + 170))));
    cam.current = { x: (-(x0 + x1) / 2) * k, y: (-(y0 + y1) / 2) * k, k };
  };

  const focusGroup = (g: Group) => {
    autoFit.current = false;
    const next = focus === g.key ? null : g.key;
    setFocus(next);
    fitTo(next ? g.members : sim.current.nodes);
  };

  // ---------- simulate + draw ----------
  useEffect(() => {
    const el = canvas.current!;
    const ctx = el.getContext("2d")!;
    let raf = 0;
    const css = getComputedStyle(document.documentElement);
    const col = (v: string) => css.getPropertyValue(v).trim() || "#888";
    const visible = (n: Node) => {
      return filterRef.current.orphans || n.deg > 0;
    };
    const inGroup = (n: Node) => {
      const key = hoverGroup.current ?? focusRef.current;
      if (!key) return true;
      const g = groupsRef.current.find((x) => x.key === key);
      return !g || g.members.includes(n);
    };
    const matches = (n: Node) =>
      inGroup(n) &&
      ( !filterRef.current.filter || n.label.toLowerCase().includes(filterRef.current.filter.toLowerCase()));

    const step = () => {
      const { nodes, edges } = sim.current;
      const a = alpha.current;
      if (a > 0.005) {
        const vis = nodes.filter(visible);
        for (let i = 0; i < vis.length; i++) {
          const n = vis[i];
          for (let j = i + 1; j < vis.length; j++) {
            const m = vis[j];
            let dx = n.x - m.x;
            let dy = n.y - m.y;
            let d2 = dx * dx + dy * dy;
            if (d2 < 1) {
              dx = Math.random() - 0.5;
              dy = Math.random() - 0.5;
              d2 = 1;
            }
            if (d2 > 250_000) continue;
            const g = inner.current.get(n.id);
            const f = ((g && g === inner.current.get(m.id) ? 420 : 900) / d2) * a;
            n.vx += dx * f;
            n.vy += dy * f;
            m.vx -= dx * f;
            m.vy -= dy * f;
          }
          const grav = inner.current.has(n.id) || n.deg ? 0.008 : 0.03;
          n.vx -= n.x * grav * a;
          n.vy -= n.y * grav * a;
        }
        // Groups: members gather around their center, neighbouring groups keep their distance.
        const areas = groupsRef.current
          .map((g) => {
            const ms = (g.members as Node[]).filter(visible);
            const c = ms.length || 1;
            return { g, ms, x: ms.reduce((t, n) => t + n.x, 0) / c, y: ms.reduce((t, n) => t + n.y, 0) / c, r: groupRadius({ members: ms, height: g.height }) };
          })
          .filter((x) => x.ms.length);
        for (const ar of areas) {
          const pull = ar.g.height ? 0.04 : 0.13;
          for (const n of ar.ms) {
            n.vx += (ar.x - n.x) * pull * a;
            n.vy += (ar.y - n.y) * pull * a;
          }
        }
        const pushApart = (p: { x: number; y: number; r: number; ms: Node[] }, q: { x: number; y: number; r: number; ms: Node[] }) => {
          let dx = q.x - p.x;
          let dy = q.y - p.y;
          let d = Math.hypot(dx, dy);
          if (d < 1) [dx, dy, d] = [Math.random() - 0.5, Math.random() - 0.5, 1];
          const over = p.r + q.r + 24 - d;
          if (over <= 0) return;
          const f = (over / d) * 0.12 * a;
          const wp = q.ms.length / (p.ms.length + q.ms.length);
          for (const n of p.ms) {
            n.vx -= dx * f * wp;
            n.vy -= dy * f * wp;
          }
          for (const n of q.ms) {
            n.vx += dx * f * (1 - wp);
            n.vy += dy * f * (1 - wp);
          }
        };
        for (let i = 0; i < areas.length; i++)
          for (let j = i + 1; j < areas.length; j++) if (areas[i].g.parent === areas[j].g.parent) pushApart(areas[i], areas[j]);
        // Files directly in a folder stay outside its subfolders' regions, loose files outside all regions.
        for (const ar of areas)
          for (const n of vis) {
            if ((inner.current.get(n.id)?.key ?? null) !== ar.g.parent) continue;
            pushApart(ar, { x: n.x, y: n.y, r: 12, ms: [n] });
          }
        for (const [p, q] of edges) {
          if (!visible(p) || !visible(q)) continue;
          const dx = q.x - p.x;
          const dy = q.y - p.y;
          const d = Math.sqrt(dx * dx + dy * dy) || 1;
          // Links across groups pull less, so they don't tear the groups into each other.
          const same = inner.current.get(p.id) === inner.current.get(q.id);
          const f = ((d - (same ? 60 : 110)) / d) * (same ? 0.06 : 0.018) * a;
          p.vx += dx * f;
          p.vy += dy * f;
          q.vx -= dx * f;
          q.vy -= dy * f;
        }
        for (const n of vis) {
          if (n.fixed) {
            n.vx = n.vy = 0;
            continue;
          }
          n.vx *= 0.6;
          n.vy *= 0.6;
          n.x += Math.max(-30, Math.min(30, n.vx));
          n.y += Math.max(-30, Math.min(30, n.vy));
        }
        alpha.current *= 0.985;
        if (autoFit.current) fitTo(vis);
      }

      // draw
      const dpr = window.devicePixelRatio || 1;
      const w = el.clientWidth;
      const h = el.clientHeight;
      if (el.width !== w * dpr || el.height !== h * dpr) {
        el.width = w * dpr;
        el.height = h * dpr;
      }
      const { x: cx, y: cy, k } = cam.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, w, h);
      ctx.translate(w / 2 + cx, h / 2 + cy);
      ctx.scale(k, k);
      const bg = col("--bg-sunken");
      const key = hoverGroup.current ?? focusRef.current;
      ctx.lineJoin = ctx.lineCap = "round";
      const labels: { x: number; y: number; text: string; color: string; on: boolean; size: number }[] = [];
      for (const g of groupsRef.current) {
        const ms = (g.members as Node[]).filter(visible);
        if (!ms.length) continue;
        const pts = hull(ms);
        const pad = groupPad(g);
        const on = !key || key === g.key || g.key.startsWith(key + "/");
        const path = () => {
          ctx.beginPath();
          pts.forEach((p, i) => (i ? ctx.lineTo(p.x, p.y) : ctx.moveTo(p.x, p.y)));
          if (pts.length === 1) ctx.lineTo(pts[0].x + 0.1, pts[0].y); // a single dot still gets its region
          ctx.closePath();
        };
        path();
        // rim, then body in an opaque tint
        ctx.strokeStyle = mix(bg, g.color, on ? 0.42 : 0.12);
        ctx.lineWidth = pad * 2 + 2.5 / k;
        ctx.stroke();
        ctx.strokeStyle = ctx.fillStyle = mix(bg, g.color, on ? 0.1 + g.depth * 0.06 : 0.04);
        ctx.lineWidth = pad * 2;
        ctx.stroke();
        ctx.fill();
        labels.push({
          x: (Math.min(...pts.map((p) => p.x)) + Math.max(...pts.map((p) => p.x))) / 2,
          y: Math.min(...pts.map((p) => p.y)) - pad - 5 / k,
          text: g.label,
          color: g.color,
          on,
          size: g.depth ? 11.5 : 13.5,
        });
      }
      const hov = hover.current;
      const near = new Set<Node>();
      if (hov) {
        near.add(hov);
        for (const [p, q] of edges) {
          if (p === hov) near.add(q);
          if (q === hov) near.add(p);
        }
      }
      const active = useStore.getState().panes.flatMap((p) => p.tabs.filter((t) => t.id === p.active).map((t) => t.path));
      ctx.lineWidth = 1 / k;
      for (const [p, q] of edges) {
        if (!visible(p) || !visible(q)) continue;
        const lit = hov && (p === hov || q === hov);
        ctx.strokeStyle = lit ? col("--accent") : mix(bg, col("--fg-muted"), 0.55);
        ctx.globalAlpha = (hov && !lit) || !inGroup(p) || !inGroup(q) ? 0.35 : 1;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        ctx.lineTo(q.x, q.y);
        ctx.stroke();
      }
      ctx.globalAlpha = 1;
      for (const n of sim.current.nodes) {
        if (!visible(n)) continue;
        const r = (3.5 + Math.sqrt(n.deg) * 2) / Math.min(1, Math.max(0.55, k));
        const dim = (hov && !near.has(n)) || !matches(n);
        ctx.globalAlpha = dim ? 0.2 : 1;
        const color = inner.current.get(n.id)?.color ?? (n.kind === "pdf" ? col("--pdf") : col("--fg-muted"));
        const emoji = iconOf(n.id);
        ctx.beginPath();
        // Notes are dots, PDFs are small pages.
        if (n.kind === "pdf") ctx.roundRect(n.x - r * 0.85, n.y - r * 1.1, r * 1.7, r * 2.2, 2);
        else ctx.arc(n.x, n.y, emoji ? r + 5 : r, 0, Math.PI * 2);
        ctx.fillStyle = emoji ? mix(bg, color, 0.35) : color;
        ctx.fill();
        if (emoji) {
          ctx.font = `${(r + 5) * 1.25}px "Apple Color Emoji", sans-serif`;
          ctx.textAlign = "center";
          ctx.textBaseline = "middle";
          ctx.fillStyle = col("--fg");
          ctx.fillText(emoji, n.x, n.y + 0.5);
          ctx.textBaseline = "alphabetic";
        }
        if (active.includes(n.id)) {
          ctx.strokeStyle = col("--fg");
          ctx.lineWidth = 2 / k;
          ctx.stroke();
          ctx.lineWidth = 1 / k;
        }
        if (k > 0.42 || near.has(n) || (filterRef.current.filter && matches(n)) || n.deg > 4) {
          ctx.fillStyle = col("--fg-soft");
          ctx.font = `${(near.has(n) ? 12.5 : 11) / k}px -apple-system, sans-serif`;
          ctx.textAlign = "center";
          ctx.fillText(n.label.length > 28 ? n.label.slice(0, 27) + "…" : n.label, n.x, n.y + r + (emoji ? 5 : 0) + 12 / k);
        }
      }
      for (const l of labels) {
        ctx.globalAlpha = l.on ? 1 : 0.35;
        ctx.font = `600 ${l.size / k}px -apple-system, sans-serif`;
        ctx.textAlign = "center";
        // outline in the background color keeps the label readable over lines
        ctx.strokeStyle = bg;
        ctx.lineWidth = 4 / k;
        ctx.strokeText(l.text, l.x, l.y);
        ctx.fillStyle = l.color;
        ctx.fillText(l.text, l.x, l.y);
      }
      ctx.globalAlpha = 1;
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [theme]);

  // ---------- interaction ----------
  const toWorld = (e: { clientX: number; clientY: number }) => {
    const r = canvas.current!.getBoundingClientRect();
    const { x, y, k } = cam.current;
    return { x: (e.clientX - r.left - r.width / 2 - x) / k, y: (e.clientY - r.top - r.height / 2 - y) / k };
  };
  const nodeAt = (e: { clientX: number; clientY: number }) => {
    const p = toWorld(e);
    let best: Node | null = null;
    let bd = (12 / cam.current.k) ** 2;
    for (const n of sim.current.nodes) {
      if (!filterRef.current.orphans && n.deg === 0) continue;
      const d = (n.x - p.x) ** 2 + (n.y - p.y) ** 2;
      if (d < bd) {
        bd = d;
        best = n;
      }
    }
    return best;
  };

  useEffect(() => {
    const el = canvas.current!;
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      autoFit.current = false;
      const c = cam.current;
      const r = el.getBoundingClientRect();
      const mx = e.clientX - r.left - r.width / 2;
      const my = e.clientY - r.top - r.height / 2;
      if (e.ctrlKey || e.metaKey || Math.abs(e.deltaY) > Math.abs(e.deltaX) * 2) {
        const k2 = Math.min(4, Math.max(0.15, c.k * Math.exp(-e.deltaY * (e.ctrlKey ? 0.01 : 0.002))));
        c.x = mx - ((mx - c.x) * k2) / c.k;
        c.y = my - ((my - c.y) * k2) / c.k;
        c.k = k2;
      } else {
        c.x -= e.deltaX;
        c.y -= e.deltaY;
      }
    };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, []);

  const onPointerDown = (e: React.PointerEvent) => {
    autoFit.current = false;
    const n = nodeAt(e);
    const start = { x: e.clientX, y: e.clientY };
    const cam0 = { ...cam.current };
    let moved = false;
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const move = (ev: PointerEvent) => {
      if (Math.hypot(ev.clientX - start.x, ev.clientY - start.y) > 3) moved = true;
      if (n) {
        const p = toWorld(ev);
        n.x = p.x;
        n.y = p.y;
        n.fixed = true;
        alpha.current = Math.max(alpha.current, 0.3);
      } else {
        cam.current.x = cam0.x + ev.clientX - start.x;
        cam.current.y = cam0.y + ev.clientY - start.y;
      }
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      if (n) n.fixed = false;
      if (n && !moved) useStore.getState().openFile(n.id, ev.metaKey ? { pane: "other" } : {});
    };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
  };

  const nodes = sim.current.nodes;
  return (
    <div className="view graph-view">
      <ViewHeader title="Graph" sub={tx`${nodes.length} Dateien · ${sim.current.edges.length} Verbindungen`}>
        <div className="seg sm" role="group" aria-label={tx("Gruppieren nach")}>
          {MODES.map((m) => (
            <button key={m.id} className={mode === m.id ? "on" : ""} title={m.title} onClick={() => chooseMode(m.id)}>
              {m.label}
            </button>
          ))}
        </div>
        <input className="view-input" autoCorrect="off" spellCheck={false} placeholder={tx("Hervorheben …")} value={filter} onChange={(e) => setFilter(e.target.value)} />
        <label className="flex items-center gap-1.5 text-xs text-[var(--fg-muted)]">
          <input type="checkbox" checked={orphans} onChange={(e) => setOrphans(e.target.checked)} /> {tx("Unverlinkte")}
        </label>
      </ViewHeader>
      <div className="graph-legend">
        {groups.map((g) => (
          <button
            key={g.key}
            className={focus === g.key ? "on" : ""}
            title={focus === g.key ? tx("Alles zeigen") : tx("Nur diese Gruppe hervorheben")}
            onMouseEnter={() => (hoverGroup.current = g.key)}
            onMouseLeave={() => (hoverGroup.current = null)}
            onClick={() => focusGroup(g)}
          >
            <i style={{ background: g.color }} />
            {g.parent && mode === "ordner" ? `${g.key.split("/").slice(0, -1).join(" › ")} › ` : ""}
            {g.label} <small>{g.members.length}</small>
          </button>
        ))}
        {mode !== "aus" && !groups.length && <span>{tx("Hier gibt es noch nichts zu gruppieren.")}</span>}
      </div>
      <canvas
        ref={canvas}
        className="graph-canvas"
        onPointerDown={onPointerDown}
        onPointerMove={(e) => {
          const n = e.buttons ? hover.current : nodeAt(e);
          hover.current = n;
          canvas.current!.style.cursor = n ? "pointer" : "grab";
        }}
        onPointerLeave={() => (hover.current = null)}
        onDoubleClick={() => {
          setFocus(null);
          autoFit.current = true;
          alpha.current = 1;
        }}
      />
    </div>
  );
}
