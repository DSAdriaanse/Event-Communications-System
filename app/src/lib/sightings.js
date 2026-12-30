// Entering bibs: shared by the Bib Tracker, the bib keypad and the volunteer page.
import { useRef, useState } from "react";
import { acceptSighting, db, recordSighting } from "@/api/ecs";
import { now } from "@/lib/clock";

export const tracksInOut = (event) => event?.tracking === "InOut";
export const TYPE_LABEL = { Completed: "Finish" };
export const typeLabel = (t) => TYPE_LABEL[t] || t;

export const FLAG_TEXT = {
  too_soon: "Too fast to get here since the last entry. Wrong bib, wrong time, or a ride?",
  off_course: "This station is not on their course. Wrong bib or wrong race?",
  backwards: "They were already past this station. Wrong bib or wrong time?",
};

/** What pressing Enter should log: Out for somebody who is in at this station, else In. */
export function usualType(event, participant, stationId) {
  if (!tracksInOut(event)) return "Seen";
  return stationId && participant?.last_sighting_type === "In" && participant.current_location_station_id === stationId ? "Out" : "In";
}

// crypto.randomUUID needs HTTPS; this does not
export const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) => b.toString(16).padStart(2, "0")).join("");

/**
 * { submit, busy, result, error, undo }. submit resolves to true when the entry was saved.
 * After a failure the same entry can be submitted again: it keeps its first time and cannot be recorded twice.
 */
export function useSightings(eventId, callsign) {
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState(null);
  const [error, setError] = useState("");
  const working = useRef(false);
  const unsent = useRef(null);

  const submit = async ({ bib, type, stationId, comment, at }) => {
    if (working.current || !bib.trim()) return false;
    working.current = true;
    setBusy(true); setError(""); setResult(null);
    const key = [bib.trim(), type, stationId, at].join("|");
    if (unsent.current?.key !== key) unsent.current = { key, clientId: newId(), at: at || now().toISOString() };
    try {
      setResult(await recordSighting({ eventId, callsign, bib: bib.trim(), type, stationId: stationId || "", comment: comment?.trim() || "", at: unsent.current.at, clientId: unsent.current.clientId }));
      unsent.current = null;
      return true;
    } catch (e) {
      setError(`Bib ${bib.trim()} was NOT saved. ${e.message} Try again.`);
      return false;
    } finally { working.current = false; setBusy(false); }
  };

  const undo = async () => {
    const r = result;
    try {
      if (r.isNew) await db.participants.delete(r.participant_id);   // the bib was only added by this entry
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
