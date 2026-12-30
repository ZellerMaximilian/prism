import type { SqlOutcome } from "../lib/api";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cell = (v: string | number | null) =>
  v === null ? '<td class="sql-null">NULL</td>' : typeof v === "number" ? `<td class="sql-num">${v}</td>` : `<td>${esc(v)}</td>`;

function table(o: Extract<SqlOutcome, { kind: "rows" }>) {
  const head = o.columns.map((c) => `<th>${esc(c)}</th>`).join("");
  const body = o.rows.map((r) => `<tr>${r.map(cell).join("")}</tr>`).join("");
  const count = o.total > o.rows.length ? `${o.rows.length} von ${o.total} Zeilen` : `${o.total} ${o.total === 1 ? "Zeile" : "Zeilen"}`;
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table><div class="sql-count">${count}</div>`;
}

/** Show query results as tables; statements without a result are summed up in one line. */
export function sqlHtml(outcomes: SqlOutcome[]): string {
  const tables = outcomes.filter((o) => o.kind === "rows").map(table);
  if (tables.length) return `<div class="sql">${tables.join("")}</div>`;
  const changed = outcomes.reduce((n, o) => n + (o.kind === "done" ? o.changed : 0), 0);
  return `<div class="sql-count">Ausgeführt${changed ? ` · ${changed} ${changed === 1 ? "Zeile" : "Zeilen"} geändert` : ""}</div>`;
}
