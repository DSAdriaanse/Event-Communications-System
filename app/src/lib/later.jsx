// Large parts of the program (the map, the text editor) that do not have to be there before the first page shows. They are fetched right
// after it, whether somebody needs them or not: ECS has to work when the connection goes, and a tab that stays open through a new release
// would not find its files on the server anymore.
import { useEffect, useState } from "react";

const parts = [];
const RETRY_MS = 15000;

/** later(() => import("@/pages/X"), "The map"): a component that shows it as soon as it is here. */
export function later(get, name) {
  let part = null, busy = null;
  const load = () => (busy ||= get().then((m) => { part = m.default; }).finally(() => { busy = null; }));
  parts.push(() => part || load());
  return function Later(props) {
    const [, again] = useState(0), [failed, setFailed] = useState(false);
    useEffect(() => {
      if (part) return;
      let gone = false, timer;
      const attempt = () => load().then(() => { if (!gone) again((n) => n + 1); }).catch(() => { if (!gone) { setFailed(true); timer = setTimeout(attempt, RETRY_MS); } });
      attempt();
      return () => { gone = true; clearTimeout(timer); };
    }, []);
    if (part) { const Part = part; return <Part {...props} />; }
    return (
      <div role="status" className="p-6 text-sm text-gray-400">
        {failed ? <>{name} could not be loaded. It is tried again as long as this page is open. If ECS was just updated, <button type="button" onClick={() => window.location.reload()} className="underline text-cyan-400">load the page again</button>.</> : "Loading…"}
      </div>
    );
  };
}

/** Fetch what is not here yet, one after the other, until all of it is. */
export function fetchParts() {
  const next = async () => {
    let missing = false;
    for (const p of parts) { try { await p(); } catch { missing = true; } }
    if (missing) setTimeout(next, RETRY_MS);
  };
  setTimeout(next, 1500);
}
