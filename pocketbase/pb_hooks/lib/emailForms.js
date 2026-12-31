// The look of a mailed bulletin (lib/functions.js). The ICS forms are in lib/icsForms.js.
const CSS = `
  body { font-family: Arial, sans-serif; font-size: 11pt; color: #111; max-width: 960px; margin: 0 auto; padding: 20px; }
  h2 { margin: 0 0 4px; font-size: 16pt; color: #0891b2; }
  .subtitle { font-size: 10pt; color: #444; margin-bottom: 16px; }
  .section { margin-bottom: 20px; }
  .section-title { font-weight: bold; font-size: 11pt; border-bottom: 2px solid #1a1a2e; padding-bottom: 4px; margin-bottom: 8px; color: #1a1a2e; }
  .meta-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 6px 24px; margin-bottom: 16px; }
  .field { border: 1px solid #ccc; padding: 4px 8px; border-radius: 3px; }
  .field .label { font-size: 8pt; color: #888; }
  .field .value { font-size: 11pt; font-weight: bold; }
  table { width: 100%; border-collapse: collapse; font-size: 9.5pt; }
  th { background: #1a1a2e; color: #fff; padding: 6px 8px; text-align: left; border: 1px solid #333; }
  td { padding: 5px 8px; border: 1px solid #bbb; vertical-align: top; }
  tr:nth-child(even) td { background: #f5f5f5; }
  .footer { margin-top: 20px; font-size: 9pt; color: #666; border-top: 1px solid #ddd; padding-top: 8px; }
  .issued-by { background: #f0f9ff; border: 1px solid #bae6fd; border-radius: 6px; padding: 10px 14px; margin-bottom: 16px; font-size: 10pt; }
`;

module.exports = { CSS };
