// The line at the end of every report, form and e-mail. The app has the same one in app/src/lib/copyright.js.
const COPYRIGHT = "Copyright \u00a9 2026 David Adriaanse, K6DSA \u00b7 Vibe coded with Claude";
const LINE = `<div style="margin-top:14px;text-align:center;font:8pt Arial,sans-serif;color:#888">${COPYRIGHT}</div>`;

const withCopyright = (html) => html.replace(/<\/body>(?![\s\S]*<\/body>)/i, () => `${LINE}</body>`);

module.exports = { withCopyright };
