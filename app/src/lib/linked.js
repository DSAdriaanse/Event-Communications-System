import { useEffect, useRef } from "react";
import { useLocation } from "react-router-dom";

/** A link in an alert ends in ?item=<id>: once that row is on the page, bring it into view and mark it. attr: the data attribute of the rows. */
export function useLinkedItem(attr) {
  const id = new URLSearchParams(useLocation().search).get("item"), done = useRef("");
  useEffect(() => {
    if (!id || done.current === id) return;
    const row = document.querySelector(`[${attr}="${CSS.escape(id)}"]`);
    if (!row) return;
    done.current = id;
    row.scrollIntoView({ block: "center" });
    row.classList.add("ring-2", "ring-cyan-400");
  });
}
