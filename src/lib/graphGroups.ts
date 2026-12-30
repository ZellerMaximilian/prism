/** Grouping for the graph view. A node's group is a chain from outer to inner, e.g. ["Uni", "Uni/Analysis 2"]. */
export type GroupMode = "ordner" | "tags" | "links" | "aus";

export interface GNode {
  id: string;
  x: number;
  y: number;
  deg: number;
}

export interface Group {
  key: string;
  label: string;
  parent: string | null;
  color: string;
  /** nesting: 0 = outermost */
  depth: number;
  /** levels of groups inside this one (outer regions get more padding) */
  height: number;
  /** all nodes inside, including those of nested groups */
  members: GNode[];
}

const PALETTE = ["#7c6cf0", "#2fa37a", "#e08a2e", "#d4537e", "#3a8fd9", "#b0863c", "#18a3b5", "#a55be0", "#6f9c34", "#c8553d"];

const prefixes = (path: string) => path.split("/").map((_, i, a) => a.slice(0, i + 1).join("/"));

export const folderChain = (path: string) => (path.includes("/") ? prefixes(path.slice(0, path.lastIndexOf("/"))) : []);

/** A note with several tags belongs to the one that most notes share; nested tags (uni/ana) nest. */
export function tagChain(tags: string[], count: Map<string, number>) {
  const best = [...tags].sort((a, b) => (count.get(b) ?? 0) - (count.get(a) ?? 0) || a.localeCompare(b))[0];
  return best ? prefixes(best) : [];
}

/** Communities of densely linked nodes (greedy modularity). Returns node id → id of its best linked member. */
export function communities(nodes: GNode[], edges: [GNode, GNode][]): Map<string, string> {
  const nb = new Map<GNode, GNode[]>(nodes.map((n) => [n, []]));
  for (const [a, b] of edges) {
    nb.get(a)!.push(b);
    nb.get(b)!.push(a);
  }
  const m2 = edges.length * 2 || 1;
  const com = new Map<GNode, number>(nodes.map((n, i) => [n, i]));
  const total = nodes.map((n) => nb.get(n)!.length);
  for (let round = 0, moved = true; moved && round < 20; round++) {
    moved = false;
    for (const n of nodes) {
      const k = nb.get(n)!.length;
      if (!k) continue;
      const own = com.get(n)!;
      const w = new Map<number, number>([[own, 0]]);
      for (const x of nb.get(n)!) w.set(com.get(x)!, (w.get(com.get(x)!) ?? 0) + 1);
      total[own] -= k;
      const gain = (c: number) => w.get(c)! - (total[c] * k) / m2;
      let best = own;
      for (const c of w.keys()) if (gain(c) > gain(best) + 1e-9) best = c;
      total[best] += k;
      if (best !== own) {
        com.set(n, best);
        moved = true;
      }
    }
  }
  const lists = new Map<number, GNode[]>();
  for (const n of nodes) lists.set(com.get(n)!, [...(lists.get(com.get(n)!) ?? []), n]);
  const out = new Map<string, string>();
  for (const l of lists.values()) {
    if (l.length < 2) continue;
    const hub = l.reduce((a, b) => (b.deg > a.deg ? b : a));
    for (const n of l) out.set(n.id, hub.id);
  }
  return out;
}

function shade(hex: string, f: number) {
  const n = parseInt(hex.slice(1), 16);
  const c = [n >> 16, (n >> 8) & 255, n & 255].map((v) => Math.round(f > 0 ? v + (255 - v) * f : v * (1 + f)));
  return "#" + c.map((v) => v.toString(16).padStart(2, "0")).join("");
}

/** Opaque mix of two hex colors, so overlapping fills and strokes of one region don't add up. */
export function mix(a: string, b: string, t: number) {
  const p = (h: string) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));
  const [x, y] = [p(a), p(b)];
  return `rgb(${x.map((v, i) => Math.round(v + (y[i] - v) * t)).join(",")})`;
}

export function buildGroups(nodes: GNode[], chains: Map<string, string[]>, label: (key: string) => string): Group[] {
  const by = new Map<string, Group>();
  for (const n of nodes) {
    const chain = chains.get(n.id) ?? [];
    chain.forEach((key, i) => {
      let g = by.get(key);
      if (!g) by.set(key, (g = { key, label: label(key), parent: chain[i - 1] ?? null, color: "", depth: i, height: 0, members: [] }));
      g.members.push(n);
      g.height = Math.max(g.height, chain.length - 1 - i);
    });
  }
  const groups = [...by.values()].sort((a, b) => a.key.localeCompare(b.key));
  // Each top-level group gets its own color; subgroups get the next free ones so neighbours stay distinguishable.
  groups.forEach((g, i) => {
    const base = PALETTE[i % PALETTE.length];
    g.color = i < PALETTE.length ? base : shade(base, i % 2 ? 0.3 : -0.25);
  });
  return groups.sort((a, b) => a.depth - b.depth || a.key.localeCompare(b.key));
}

/** Convex hull (monotone chain). */
export function hull(pts: { x: number; y: number }[]) {
  if (pts.length < 3) return pts;
  const p = [...pts].sort((a, b) => a.x - b.x || a.y - b.y);
  const cross = (o: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }) =>
    (a.x - o.x) * (b.y - o.y) - (a.y - o.y) * (b.x - o.x);
  const half = (list: typeof p) => {
    const h: typeof p = [];
    for (const q of list) {
      while (h.length > 1 && cross(h[h.length - 2], h[h.length - 1], q) <= 0) h.pop();
      h.push(q);
    }
    h.pop();
    return h;
  };
  return [...half(p), ...half(p.reverse())];
}
