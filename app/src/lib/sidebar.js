// The order of the sidebar. Pure. Sections are { key, label, items: [page] }; key is the section's original name, so it is still
// known after it was renamed.

/**
 * saved (system-wide, or this device's own) on top of base. Pages that do not exist (anymore) are dropped. Pages that are new since
 * it was saved go to the section they belong to, which is made if it is not there.
 */
export function arrange(base, saved) {
  if (!Array.isArray(saved) || !saved.length) return base;
  const known = new Set(base.flatMap((g) => g.items)), used = new Set();
  const out = saved.map((g) => ({
    key: g.key || g.label, label: String(g.label || ""),
    items: (g.items || []).map((i) => (typeof i === "string" ? i : i?.page)).filter((p) => known.has(p) && !used.has(p) && used.add(p)),
  }));
  base.forEach((g, i) => {
    const added = g.items.filter((p) => !used.has(p));
    if (!added.length) return;
    const target = out.find((x) => x.key === g.key) || out.find((x) => x.label === g.label);
    if (target) target.items.push(...added);
    else out.splice(i, 0, { ...g, items: added });
  });
  return out;
}

/** What is wrong with a list of sections, or "". */
export function sidebarError(groups) {
  const names = groups.map((g) => g.label.trim().toLowerCase());
  if (names.some((n) => !n)) return "Every section needs a name.";
  if (new Set(names).size !== names.length) return "Two sections have the same name.";
  return "";
}
