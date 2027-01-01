import { cleanRich } from "@/lib/safeHtml";

/** The old editor wrote nested lists as one flat list with "ql-indent-N" classes. Make them real nested lists. */
function nestLists(html) {
  if (!html.includes("ql-indent-")) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("ol, ul").forEach((list) => {
    const last = [null];              // the latest item per level
    [...list.children].forEach((li) => {
      const level = Math.min(Number(/ql-indent-(\d)/.exec(li.className)?.[1] || 0), last.length);
      li.removeAttribute("class");
      last.length = level + 1;
      const parent = level > 0 ? last[level - 1] : null;
      if (parent) {
        let sub = [...parent.children].find((x) => x.tagName === list.tagName);
        if (!sub) parent.append((sub = doc.createElement(list.tagName)));
        sub.append(li);
      }
      last[level] = li;
    });
  });
  return doc.body.innerHTML;
}
/** It also put colors on the bold or link tag itself. The new one looks for them on a span. */
function spanColors(html) {
  if (!/<(strong|em|u|s|a|b|i)\b[^>]*style=/i.test(html)) return html;
  const doc = new DOMParser().parseFromString(html, "text/html");
  doc.querySelectorAll("strong[style], em[style], u[style], s[style], a[style], b[style], i[style]").forEach((x) => {
    const span = doc.createElement("span");
    span.setAttribute("style", x.getAttribute("style"));
    x.removeAttribute("style");
    span.append(...x.childNodes);
    x.append(span);
  });
  return doc.body.innerHTML;
}
/** Stored text as the editor and RichView take it. */
export const incoming = (html) => spanColors(nestLists(cleanRich(html)));

/** Formatted text to read. */
export const RichView = ({ html, empty = "Nothing here yet.", className = "" }) =>
  html ? <div className={`rich-text ${className}`} dangerouslySetInnerHTML={{ __html: incoming(html) }} /> : <p className={`text-gray-600 italic text-sm ${className}`}>{empty}</p>;
