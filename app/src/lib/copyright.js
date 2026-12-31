// Shown on every page and on every printed form. The server has the same line in pocketbase/pb_hooks/lib/copyright.js.
export const COPYRIGHT = "Copyright \u00a9 2026 David Adriaanse, K6DSA \u00b7 Vibe coded with Claude";

const LINE = `<div style="margin-top:14px;text-align:center;font:8pt Arial,sans-serif;color:#888">${COPYRIGHT}</div>`;

/** A printable page with the line at its end. */
export const withCopyright = (html) => html.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => `${LINE}</body>`);
