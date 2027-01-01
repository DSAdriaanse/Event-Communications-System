/** The address of a heading, made the way GitHub does, so that links in docs/MANUAL.md work there and in ECS. */
export const slugs = () => {
  const used = new Map();
  return (text) => {
    const s = text.toLowerCase().replace(/[^\p{L}\p{N}\s_-]/gu, "").trim().replace(/\s/g, "-"), n = used.get(s) || 0;
    used.set(s, n + 1);
    return n ? `${s}-${n}` : s;
  };
};
