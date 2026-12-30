/** Parse CSV (or tab-separated) text into rows of trimmed cells. Handles quotes, quoted commas and line breaks. */
export function parseCsv(text) {
  const src = String(text || "").replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
  const first = src.split("\n", 1)[0];
  const sep = !first.includes(",") && first.includes("\t") ? "\t" : !first.includes(",") && first.includes(";") ? ";" : ",";
  const rows = [];
  let row = [], cell = "", quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i];
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && !cell.trim()) { quoted = true; cell = ""; }
    else if (c === sep) { row.push(cell.trim()); cell = ""; }
    else if (c === "\n") { row.push(cell.trim()); rows.push(row); row = []; cell = ""; }
    else cell += c;
  }
  row.push(cell.trim()); rows.push(row);
  return rows.filter((r) => r.some((x) => x));
}

/**
 * A participant list: { rows: [{ bib_number, runner_name, race_id? }], errors: [text] }.
 * Needs a bib column and a name column (or first and last name). A race column is matched to a race's name or label.
 */
export function readParticipants(text, races = []) {
  const [head, ...body] = parseCsv(text);
  if (!head) return { rows: [], errors: [] };
  const h = head.map((x) => x.toLowerCase());
  const col = (f) => h.findIndex(f);
  const bib = col((x) => x.includes("bib"));
  const race = col((x) => /race|distance|division/.test(x));
  const firstName = col((x) => /first/.test(x)), lastName = col((x) => /last|surname/.test(x));
  const name = col((x) => x.includes("name") && !/first|last|race|surname/.test(x));
  if (bib < 0 || (name < 0 && (firstName < 0 || lastName < 0))) return { rows: [], errors: ['The file needs a "bib" column and a "name" column (or first and last name).'] };
  const errors = [], rows = [], seen = {}, unknown = new Set();
  body.forEach((r) => {
    const bib_number = r[bib] || "";
    const runner_name = name >= 0 ? r[name] || "" : `${r[firstName] || ""} ${r[lastName] || ""}`.trim();
    if (!bib_number || !runner_name) return;
    if (seen[bib_number]) { errors.push(`Bib ${bib_number} is in the file twice.`); return; }
    seen[bib_number] = true;
    const row = { bib_number, runner_name };
    if (race >= 0 && r[race] && races.length) {
      const want = r[race].toLowerCase();
      const hit = races.find((x) => x.name.toLowerCase() === want || (x.label || "").toLowerCase() === want);
      if (hit) row.race_id = hit.id; else unknown.add(r[race]);
    }
    rows.push(row);
  });
  unknown.forEach((u) => errors.push(`"${u}" is not a race of this event.`));
  return { rows, errors };
}
