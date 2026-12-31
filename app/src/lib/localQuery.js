// The few kinds of questions the pages ask PocketBase, answered from a list on this device. Pure.
const text = (v) => (v === null || v === undefined ? "" : v);

/** Equal in the way PocketBase means it: an empty field is "", false or 0. */
const same = (a, b) => { const x = text(a), y = text(b); return x === y || (!x && !y) || String(x) === String(y); };

function compare(a, b) {
  const x = text(a), y = text(b);
  if (typeof x === "number" && typeof y === "number") return x - y;
  return String(x) < String(y) ? -1 : String(x) > String(y) ? 1 : 0;
}

/** rows that match every field of query, in the order of sort ("-created_date" or "sort_order,name"), at most limit of them. */
export function localQuery(rows, query = {}, sort = "", limit = 0) {
  const wanted = Object.entries(query || {}).filter(([, v]) => v !== undefined);
  const out = rows.filter((r) => wanted.every(([k, v]) => same(r[k], v)));
  const keys = String(sort || "").split(",").map((k) => k.trim()).filter(Boolean).map((k) => (k[0] === "-" ? [k.slice(1), -1] : [k, 1]));
  if (keys.length) out.sort((a, b) => { for (const [k, d] of keys) { const c = compare(a[k], b[k]) * d; if (c) return c; } return 0; });
  return limit ? out.slice(0, Number(limit)) : out;
}
