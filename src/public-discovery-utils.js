// Display-only helpers: the production API will apply these limits to its database queries.
const escapeText = (s) =>
  String(s ?? "").replace(
    /[&<>"']/g,
    (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]
  );
export function formatLeagueDate(value) {
  const m = String(value ?? "").match(/^(\d{4})-(\d{2})-(\d{2})(?:T.*)?$/);
  return m ? m[2] + "/" + m[3] + "/" + m[1] : String(value ?? "");
}
export function paginateResults(rows, page = 1, pageSize = 5) {
  const size = Math.max(1, Math.min(100, Math.trunc(pageSize) || 5)),
    total = rows.length,
    pages = Math.max(1, Math.ceil(total / size)),
    current = Math.min(pages, Math.max(1, Math.trunc(page) || 1));
  const start = (current - 1) * size;
  return {
    rows: rows.slice(start, start + size),
    total,
    pages,
    current,
    start: total ? start + 1 : 0,
    end: Math.min(start + size, total),
  };
}
export function discoveryPager(info, action) {
  if (info.pages <= 1) return "";
  const button = (n, label) =>
    '<button class="public-link" data-action="' +
    escapeText(action) +
    ":" +
    n +
    '">' +
    label +
    "</button>";
  return (
    '<div class="history-pagination">' +
    (info.current > 1 ? button(info.current - 1, "Previous") : "") +
    "<span>Page " +
    info.current +
    " of " +
    info.pages +
    "</span>" +
    (info.current < info.pages ? button(info.current + 1, "Next") : "") +
    "</div>"
  );
}
