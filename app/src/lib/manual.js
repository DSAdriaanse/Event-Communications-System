import { NAMES } from "./modules";
import { slugs } from "./manualSlugs";

/** The part of the manual that belongs to a page. Somebody on the volunteer page gets the part for volunteers. */
export const partFor = (page) => (page === "VolunteerMobile" || page === "BibMobile" ? "volunteer" : NAMES[page] ? slugs()(NAMES[page]) : "");

/** On a computer the manual opens in a window of its own, at the right of the screen. Opening it again turns that window to the new part.
    On a phone or a tablet, and where the browser does not allow a window, it is a layer over the page: what was typed stays there. */
export function openManual(part = "") {
  if (window.matchMedia("(min-width: 1024px) and (pointer: fine)").matches) {
    const { availLeft = 0, availTop = 0, availWidth, availHeight } = window.screen, width = Math.min(640, Math.round(availWidth * 0.42));
    const w = window.open(`/Manual${part ? `#${part}` : ""}`, "ecs-manual", `popup,width=${width},height=${availHeight},left=${availLeft + availWidth - width},top=${availTop}`);
    if (w) { try { w.focus(); } catch { /* it is open, that is enough */ } return; }
  }
  window.dispatchEvent(new CustomEvent("ecs-manual", { detail: part }));
}
