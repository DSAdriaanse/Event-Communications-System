// Getting a text to and from a radio program.
export async function copyText(text) {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* no https, or not allowed: the old way */ }
  const t = document.createElement("textarea");
  t.value = text; t.style.position = "fixed"; t.style.opacity = "0"; document.body.appendChild(t); t.select();
  try { return document.execCommand("copy"); } catch { return false; } finally { t.remove(); }
}
export function saveText(name, text) {
  const url = URL.createObjectURL(new Blob([text.replace(/\n/g, "\r\n")], { type: "text/plain" })), a = document.createElement("a");
  a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 10000);
}
