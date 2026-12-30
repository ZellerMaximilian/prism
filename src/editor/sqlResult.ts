import type { SqlOutcome } from "../lib/api";
import { count, tx } from "../lib/i18n";

const esc = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const cell = (v: string | number | null) =>
  v === null ? '<td class="sql-null">NULL</td>' : typeof v === "number" ? `<td class="sql-num">${v}</td>` : `<td>${esc(v)}</td>`;

function table(o: Extract<SqlOutcome, { kind: "rows" }>) {
  const head = o.columns.map((c) => `<th>${esc(c)}</th>`).join("");
  const body = o.rows.map((r) => `<tr>${r.map(cell).join("")}</tr>`).join("");
  const rows = o.total > o.rows.length ? tx`${o.rows.length} von ${o.total} Zeilen` : count(o.total, "Zeile", "Zeilen");
  return `<table><thead><tr>${head}</tr></thead><tbody>${body}</tbody></table><div class="sql-count">${rows}</div>`;
}

/** Show query results as tables; statements without a result are summed up in one line. */
export function sqlHtml(outcomes: SqlOutcome[]): string {
  const tables = outcomes.filter((o) => o.kind === "rows").map(table);
  if (tables.length) return `<div class="sql">${tables.join("")}</div>`;
  const changed = outcomes.reduce((n, o) => n + (o.kind === "done" ? o.changed : 0), 0);
  return tx`<div class="sql-count">Ausgeführt${changed ? tx` · ${count(changed, "Zeile", "Zeilen")} geändert` : ""}</div>`;
}
