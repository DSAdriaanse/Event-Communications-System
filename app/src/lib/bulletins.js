// Which stations have a bulletin, and whether it still counts. Pure.
export const HOW = { device: "ACK at the station", voice: "read to them on the radio", text: "in an update by text" };

/** Stations that have to know: open ones, without net control itself. */
export const stationsToTell = (stations) => stations.filter((s) => s.status !== "Closed" && s.type !== "Net Control");
export const stillCounts = (b) => !b.withdrawn_at && !b.replaced_by && !b.from_net;

/** { told: [{ station, ack }], open: [station] }. acks: records of bulletin_acks; waiting: [{ bulletinId, stationId, how }] not sent yet from this device. */
export function whoHas(b, stations, acks, waiting = []) {
  const mine = new Map(acks.filter((a) => a.bulletin_id === b.id).map((a) => [a.station_id, a]));
  waiting.forEach((w) => { if (w.bulletinId === b.id && !mine.has(w.stationId)) mine.set(w.stationId, { how: w.how || "device", waiting: true }); });
  // also a station that closed since
  const told = stations.filter((s) => mine.has(s.id)).map((station) => ({ station, ack: mine.get(station.id) }));
  return { told, open: stationsToTell(stations).filter((s) => !mine.has(s.id)) };
}
/** Bulletins that this station has not acknowledged. None at net control, or without a station. */
export const notRead = (list, acks, stationId, stations) => (!stationId || !stationsToTell(stations).some((s) => s.id === stationId) ? [] : list.filter((b) => stillCounts(b) && !acks.some((a) => a.bulletin_id === b.id && a.station_id === stationId)));

/** "Withdrawn", "Replaced by #7", or "". list: to find the number of the one that replaced it. */
export function endOf(b, list = []) {
  if (b.replaced_by) { const n = list.find((x) => x.id === b.replaced_by); return `Replaced by ${n?.message_number ? `#${n.message_number}` : "a newer one"}`; }
  return b.withdrawn_at ? "Withdrawn" : "";
}
