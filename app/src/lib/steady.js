/**
 * Load again after a change, without doing it for every single one: after a pause of wait ms, but at the latest after most ms, because
 * while a station catches up there is no pause for minutes. One at a time, so an old answer never replaces a newer one.
 * Returns a function to call on every change; its stop() ends it.
 */
export function steady(load, wait = 300, most = 4000) {
  let timer = null, first = 0, busy = false, again = false, gone = false;
  const go = () => {
    if (gone) return;
    if (busy) { again = true; return; }
    const now = Date.now();
    first ||= now;
    clearTimeout(timer);
    timer = setTimeout(run, Math.max(0, Math.min(wait, first + most - now)));
  };
  const run = async () => {
    first = 0; busy = true;
    try { await load(); } catch (e) { if (e?.status) console.warn("could not load again", e); }     // no connection: loads again when it is back
    busy = false;
    if (again) { again = false; go(); }
  };
  go.stop = () => { gone = true; clearTimeout(timer); };
  return go;
}
