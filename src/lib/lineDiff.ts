export interface DiffLine {
  kind: "same" | "add" | "del";
  text: string;
}

/** Line-by-line difference from `a` to `b` (longest common subsequence). */
export function lineDiff(a: string, b: string): DiffLine[] {
  const x = a.split("\n");
  const y = b.split("\n");
  let start = 0;
  while (start < x.length && start < y.length && x[start] === y[start]) start++;
  let end = 0;
  while (end < x.length - start && end < y.length - start && x[x.length - 1 - end] === y[y.length - 1 - end]) end++;
  const p = x.slice(start, x.length - end);
  const q = y.slice(start, y.length - end);
  const line = (kind: DiffLine["kind"]) => (text: string): DiffLine => ({ kind, text });
  const mid: DiffLine[] = [];
  if (p.length * q.length > 4_000_000) {
    // Too different to be worth comparing.
    mid.push(...p.map(line("del")), ...q.map(line("add")));
  } else {
    const w = q.length + 1;
    const len = new Uint32Array((p.length + 1) * w);
    for (let i = p.length - 1; i >= 0; i--)
      for (let j = q.length - 1; j >= 0; j--)
        len[i * w + j] = p[i] === q[j] ? len[(i + 1) * w + j + 1] + 1 : Math.max(len[(i + 1) * w + j], len[i * w + j + 1]);
    let i = 0;
    let j = 0;
    while (i < p.length || j < q.length) {
      if (i < p.length && j < q.length && p[i] === q[j]) {
        mid.push({ kind: "same", text: p[i++] });
        j++;
      } else if (i < p.length && (j === q.length || len[(i + 1) * w + j] >= len[i * w + j + 1])) mid.push({ kind: "del", text: p[i++] });
      else mid.push({ kind: "add", text: q[j++] });
    }
  }
  return [...x.slice(0, start).map(line("same")), ...mid, ...x.slice(x.length - end).map(line("same"))];
}
