// Entering bibs: shared by the Bib Entry, the bib keypad and the volunteer page.
import { useRef, useState } from "react";
import { acceptSighting, db } from "@/api/ecs";
import { discard, enter, takeBack } from "@/lib/outbox";
import { now } from "@/lib/clock";

export const tracksInOut = (event) => event?.tracking === "InOut";
export const TYPE_LABEL = { Completed: "Finish" };
export const typeLabel = (t) => TYPE_LABEL[t] || t;

export const FLAG_TEXT = {
  too_soon: "Too fast to get here since the last entry. Wrong bib, wrong time, or a ride?",
  off_course: "This station is not on their course. Wrong bib or wrong race?",
  skipped: "Stations in between logged others, but not this bib. Wrong bib?",
  backwards: "They were already past this station. Wrong bib or wrong time?",
};

/** A bib as it will be once the entries waiting on this phone have been sent, so In and Out alternate without a connection too. */
export function withWaiting(participant, bib, entries, eventId) {
  const last = entries.filter((e) => !e.kind && e.eventId === eventId && !e.refused && e.bib.toUpperCase() === bib.trim().toUpperCase() && ["In", "Out", "Seen"].includes(e.type)).pop();
  return last ? { ...participant, last_sighting_type: last.type, current_location_station_id: last.stationId } : participant;
}

/** What pressing Enter should log: Out for somebody who is in at this station, else In. */
export function usualType(event, participant, stationId) {
  if (!tracksInOut(event)) return "Seen";
  return stationId && participant?.last_sighting_type === "In" && participant.current_location_station_id === stationId ? "Out" : "In";
}

// crypto.randomUUID needs HTTPS; this does not
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

/** Something else that happened: kind "request" | "log" | "check" | "task" | "ack". Resolves like enter(); { failed } when this device cannot store it. */
export async function enterOther(kind, eventId, data, callsign = "") {
  const clientId = newId();
  try { const r = await enter({ clientId, kind, eventId, callsign, at: now().toISOString(), data }); if (r.refused) discard(clientId); return r; }
  catch { return { failed: true, refused: "This device cannot store it. Write it down." }; }
}

/**
 * { submit, busy, result, error, undo, accept }. submit resolves to true when the entry is safe: on the server, or on this phone
 * waiting for a connection (result.waiting). See lib/outbox.js.
 */
export function useSightings(eventId, callsign) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const working = useRef(false);

  const submit = async ({ bib, type, stationId, stationName, comment, at }) => {
    if (working.current || !bib.trim()) return false;
    working.current = true;
    setBusy(true); setError(""); setResult(null);
    const entry = { clientId: newId(), eventId, callsign: callsign || "", bib: bib.trim(), type, stationId: stationId || "", stationName: stationName || "", comment: comment?.trim() || "", at: at || now().toISOString() };
    try {
      const r = await enter(entry);
      if (r.refused) { discard(entry.clientId); setError(`Bib ${entry.bib} was NOT saved. ${r.refused}`); return false; }
      setResult(r.result || { waiting: true, clientId: entry.clientId, bib: entry.bib, type, timestamp: entry.at });
      return true;
    } catch {
      setError(`Bib ${entry.bib} was NOT saved: this phone cannot store it. Write it down.`);
      return false;
    } finally { working.current = false; setBusy(false); }
  };

  const undo = async () => {
    const r = result;
    try {
      if (r.waiting) takeBack({ clientId: r.clientId, eventId });
      else if (r.joined) { setError("This one was here already, before you entered it. To remove it, open the bib."); return false; }
      else if (r.isNew) await db.participants.delete(r.participant_id);   // the bib was only added by this entry
      else await db.participantStatusUpdates.delete(r.id);
      setResult({ ...r, undone: true });
      return true;
    } catch (e) { setError(`Could not undo. ${e?.message || ""}`); return false; }
  };

  /** "It is right": puts the bib at this station although it does not fit. */
  const accept = async () => {
    try { setResult({ ...result, ...(await acceptSighting(eventId, result.id)) }); return true; } catch (e) { setError(e.message); return false; }
  };

  return { submit, busy, result, error, undo, accept };
}
