// Stored text (names, callsigns, log entries, notes ...) is typed by many people, so it must never be treated
// as HTML. The printable forms and map labels build HTML from strings; they get their data through here.
import { withCopyright } from "@/lib/copyright";
import DOMPurify from "dompurify";

const MAP = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const escapeHtml = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => MAP[c]);

/** Copy of a record, list or tree with every string escaped, ready to be put into an HTML template. */
export function escapeDeep(v) {
  if (typeof v === "string") return escapeHtml(v);
  if (Array.isArray(v)) return v.map(escapeDeep);
  if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, escapeDeep(x)]));
  return v;
}

/** Formatted text from the rich editors (briefing, ConOps, bulletins): keeps formatting, drops anything active. */
export const cleanRich = (html) => DOMPurify.sanitize(html || "", { FORBID_TAGS: ["style", "form", "input", "button", "iframe"] });

/** An event for the printable forms: everything escaped, the two formatted fields cleaned. */
export function eventForPrint(ev) {
  if (!ev) return ev;
  return { ...escapeDeep(ev), discussion: cleanRich(ev.discussion), conops_comms: cleanRich(ev.conops_comms) };
}

/** Only web links; "javascript:" and the like become an empty string. */
export const webUrl = (u) => (/^https?:\/\//i.test(String(u || "").trim()) ? String(u).trim() : "");

const NO_SCRIPTS = `<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data: https: http:; font-src data:">`;

/** Open a printable form in a new window and print it. Scripts cannot run in that window. */
export function openPrint(html) {
  const win = window.open("", "_blank");
  if (!win) { alert("Popup blocked! Please allow popups for this site and try again."); return; }
  win.document.write(withCopyright(html).replace(/<head>/i, `<head>${NO_SCRIPTS}`));
  win.document.close();
  setTimeout(() => { try { win.focus(); win.print(); } catch { /* closed already */ } }, 400);
}
