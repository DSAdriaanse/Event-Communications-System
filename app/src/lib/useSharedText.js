import { useCallback, useEffect, useRef, useState } from "react";
import { db } from "@/api/ecs";
import { useEvent } from "@/components/EventContext";
import { cleanRich } from "@/lib/safeHtml";

const PAUSE_MS = 1500, RETRY_MS = 10000;

/**
 * One long text of the active event (field: "discussion" or "conops_comms") that several people may edit. It saves itself
 * after a pause in typing. Each save says which text it started from, and the server refuses it when that is no longer the
 * stored one, so nobody's work is overwritten unseen.
 * { value, edit(html), save(), status: "" | "saving" | "saved" | "failed", theirs: null or the other text, takeTheirs(), keepMine() }
 */
export function useSharedText(field) {
  const { activeEvent, loadEvents } = useEvent();
  const id = activeEvent?.id, stored = activeEvent?.[field] || "";
  const [value, setValue] = useState(() => cleanRich(stored));
  const [status, setStatus] = useState("");
  const [theirs, setTheirs] = useState(null);
  const s = useRef({ id, base: stored, value: "", dirty: false, theirs: null, timer: null, busy: false });

  const show = useCallback((text) => { const c = s.current; c.base = text; c.value = cleanRich(text); c.dirty = false; c.theirs = null; setValue(c.value); setTheirs(null); }, []);

  const save = useCallback(async () => {
    const c = s.current, eventId = c.id;
    clearTimeout(c.timer);
    if (!eventId || c.theirs !== null) return;
    if (c.busy) { c.timer = setTimeout(save, 300); return; }
    if (!c.dirty) { setStatus("saved"); return; }
    const sent = c.value;
    c.busy = true; setStatus("saving");
    try {
      await db.events.update(eventId, { [field]: sent, [`base_${field}`]: c.base }, { quiet: true });
      if (c.id === eventId) { c.base = sent; c.dirty = c.value !== sent; setStatus(c.dirty ? "" : "saved"); }
    } catch (e) {
      if (c.id === eventId) {
        if (e?.status === 409) {
          try { const now = (await db.events.get(eventId))[field] || ""; if (c.id === eventId) { c.theirs = now; setTheirs(now); setStatus(""); } } catch { setStatus("failed"); c.timer = setTimeout(save, RETRY_MS); }
        } else { setStatus("failed"); if (e?.status !== 403 && e?.status !== 400) c.timer = setTimeout(save, RETRY_MS); }
      }
    } finally { c.busy = false; }
    loadEvents();
  }, [field]);   // eslint-disable-line react-hooks/exhaustive-deps

  // another event, or somebody else saved
  useEffect(() => {
    const c = s.current;
    if (c.id !== id) { c.id = id; show(stored); setStatus(""); }
    else if (stored === c.base || c.busy || stored === c.value) return;
    else if (!c.dirty) { show(stored); setStatus(""); }
    else { clearTimeout(c.timer); c.theirs = stored; setTheirs(stored); setStatus(""); }
  }, [id, stored, show]);
  useEffect(() => { const c = s.current; c.value ||= cleanRich(stored); }, []);   // eslint-disable-line react-hooks/exhaustive-deps

  // leaving with something unsaved: send it now
  useEffect(() => () => {
    const c = s.current;
    clearTimeout(c.timer);
    if (c.id === id && id && c.dirty && c.theirs === null) db.events.update(id, { [field]: c.value, [`base_${field}`]: c.base }, { quiet: true }).catch(() => {});
  }, [id, field]);

  const edit = (html) => {
    const c = s.current;
    if (html === c.value) return;
    c.value = html; c.dirty = true; setValue(html); setStatus("");
    clearTimeout(c.timer);
    if (c.theirs === null) c.timer = setTimeout(save, PAUSE_MS);
  };
  const takeTheirs = () => { show(s.current.theirs); setStatus(""); };
  const keepMine = () => { const c = s.current; c.base = c.theirs; c.theirs = null; c.dirty = true; setTheirs(null); save(); };
  return { value, edit, save, status, theirs, takeTheirs, keepMine };
}
