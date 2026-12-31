import { useOutbox } from "@/lib/outbox";
import { isNetRow } from "@/lib/netRows";
import { withEntries } from "@/lib/waitingRows";
import NetNote from "@/components/NetNote";
import { steady } from "@/lib/steady";
import { useEffect, useState, useRef } from "react";
import { db, mergeBib } from "@/api/ecs";
import { tracksInOut } from "@/lib/sightings";
import { useEvent } from "@/components/EventContext";
import { Users, Upload, Plus, Search } from "lucide-react";
import BibQuickEntry from "@/components/bibtracker/BibQuickEntry";
import BibParticipantDetail from "@/components/bibtracker/BibParticipantDetail";
import BibList from "@/components/bibtracker/BibList";
import BibImportModal from "@/components/bibtracker/BibImportModal";
import BibAddModal from "@/components/bibtracker/BibAddModal";

export default function BibTracker() {
  const { activeEventId, activeEvent, races } = useEvent();
  const tz = activeEvent?.timezone || "America/Phoenix";
  const [participants, setParticipants] = useState([]), outbox = useOutbox().entries;
  const [stations, setStations] = useState([]);
  const [updates, setUpdates] = useState([]);
  const [stops, setStops] = useState([]);
  const [loading, setLoading] = useState(true);
  const [selectedParticipant, setSelectedParticipant] = useState(null);
  const [showImport, setShowImport] = useState(false);
  const [showAdd, setShowAdd] = useState(false);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("All");
  const [raceFilter, setRaceFilter] = useState("");

  const load = async (silent = false) => {
    if (!activeEventId) { setLoading(false); return; }
    if (!silent) setLoading(true);
    let got;
    try { got = await Promise.all([
      db.participants.filter({ event_id: activeEventId }),
      db.aideStations.filter({ event_id: activeEventId }),
      db.raceStops.filter({ event_id: activeEventId }, "position"),
    ]); } catch { setLoading(false); return; }       // no connection: keep what is there
    const [ps, sts, sps] = got;
    setParticipants(ps.sort((a, b) => {
      const an = parseInt(a.bib_number) || 0;
      const bn = parseInt(b.bib_number) || 0;
      return an !== bn ? an - bn : a.bib_number.localeCompare(b.bib_number);
    }));
    setStations(sts);
    setStops(sps);
    setLoading(false);
  };

  useEffect(() => { load(); }, [activeEventId]);

  // Live updates: refetch quietly (no spinner) when records change, e.g. from the mobile app.
  useEffect(() => {
    if (!activeEventId) return;
    const refresh = steady(() => load(true));
    const unsubs = [
      db.participants.subscribe(refresh),
      db.aideStations.subscribe(refresh),
      db.raceStops.subscribe(refresh),
    ];
    return () => { refresh.stop(); unsubs.forEach((u) => u()); };
  }, [activeEventId]);

  // Entries of the bib that is open only: late in a long race there are thousands.
  const openId = selectedParticipant?.id;
  useEffect(() => {
    setUpdates([]);
    if (!openId) return;
    let gone = false;
    const get = () => db.participantStatusUpdates.filter({ participant_id: openId }).then(x => { if (!gone) setUpdates(x); }).catch(() => {});
    get();
    const refresh = steady(get), off = db.participantStatusUpdates.subscribe(e => { if (!e.data || e.data.participant_id === openId) refresh(); });
    return () => { gone = true; refresh.stop(); off(); };
  }, [openId]);

  // Bibs that were added twice before the server refused that
  const doubles = participants.map(p => p.bib_number).filter((b, i, all) => all.indexOf(b) !== i).filter((b, i, all) => all.indexOf(b) === i);
  const merge = async (bib) => {
    const names = participants.filter(p => p.bib_number === bib).map(p => p.runner_name).join(" and ");
    if (!confirm(`Merge the records for bib ${bib} (${names}) into one? All their sightings are kept.`)) return;
    try { await mergeBib(activeEventId, bib); } catch (e) { alert(e.message); }
    load(true);
  };

  const handleSelectParticipant = (p) => setSelectedParticipant(p);

  const handleDeleteParticipant = async () => {
    if (!selectedParticipant) return;
    // One call: the server deletes the participant's status updates in the same transaction.
    await db.participants.delete(selectedParticipant.id);
    setSelectedParticipant(null);
    await load();
  };

  const inOut = tracksInOut(activeEvent);
  const inStation = (p) => p.status === "Active" && p.last_sighting_type === "In";
  // the list and the numbers count what is still on this device too
  const shown = withEntries("participants", participants, outbox, activeEventId, tz).sort((a, b) => (parseInt(a.bib_number) || 0) - (parseInt(b.bib_number) || 0) || a.bib_number.localeCompare(b.bib_number));
  const filtered = shown.filter(p => {
    const matchesSearch = p.bib_number?.toLowerCase().includes(search.toLowerCase()) ||
      p.runner_name?.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = statusFilter === "All" || (statusFilter === "In station" ? inStation(p) : p.status === statusFilter);
    const matchesRace = !raceFilter || (raceFilter === "none" ? !p.race_id : p.race_id === raceFilter);
    return matchesSearch && matchesStatus && matchesRace;
  });

  const stats = {
    inStation: shown.filter(inStation).length,
    total: shown.length,
    active: shown.filter(p => p.status === "Active").length,
    dns: shown.filter(p => p.status === "DNS").length,
    dnf: shown.filter(p => p.status === "DNF").length,
    completed: shown.filter(p => p.status === "Completed").length,
  };

  if (!activeEventId) {
    return (
      <div className="min-h-screen bg-gray-950 flex items-center justify-center">
        <div className="text-center text-gray-500">
          <Users className="w-12 h-12 mx-auto mb-3 opacity-30" />
          <p>Select an event to use Bib Entry.</p>
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-6xl mx-auto space-y-5">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[11rem]">
            <h1 className="text-2xl font-bold text-white">Bib Entry</h1>
            <p className="text-gray-500 text-sm mt-1">{activeEvent?.name}</p>
          </div>
          <div className="flex gap-2">
            <button onClick={() => setShowImport(true)}
              className="edit-only flex items-center gap-2 whitespace-nowrap px-3 py-2 bg-gray-800 hover:bg-gray-700 border border-gray-700 rounded-lg text-xs text-gray-300 transition-all">
              <Upload className="w-3.5 h-3.5" /> Import CSV
            </button>
            <button onClick={() => setShowAdd(true)}
              className="edit-only flex items-center gap-2 whitespace-nowrap px-3 py-2 bg-cyan-500 hover:bg-cyan-400 text-gray-950 font-semibold rounded-lg text-xs transition-all">
              <Plus className="w-3.5 h-3.5" /> Add Participant
            </button>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-5 gap-2 sm:gap-3">
          {[
            { label: "Total", value: stats.total, color: "text-white" },
            { label: "Active", value: stats.active, color: "text-emerald-400" },
            { label: "DNS", value: stats.dns, color: "text-amber-400" },
            { label: "DNF", value: stats.dnf, color: "text-red-400" },
            { label: "Finished", value: stats.completed, color: "text-cyan-400" },
          ].map(({ label, value, color }) => (
            <div key={label} className="bg-gray-900 border border-gray-800 rounded-xl px-0.5 py-3 sm:p-3 text-center">
              <div className={`text-2xl font-bold ${color}`}>{value}</div>
              <div className="text-[11px] sm:text-xs text-gray-500 mt-0.5">{label}</div>
            </div>
          ))}
        </div>

        {/* Quick Entry */}
        <div className="edit-only"><BibQuickEntry key={activeEventId} event={activeEvent || { id: activeEventId }} stations={stations} participants={participants} onSaved={() => load(true)} /></div>

        {doubles.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 text-sm text-amber-400">
            <span>Listed more than once:</span>
            {doubles.map(b => <button key={b} onClick={() => merge(b)} className="edit-only px-2 py-1 rounded-lg border border-amber-500/40 text-xs font-semibold hover:bg-amber-500/20">Merge bib {b}</button>)}
          </div>
        )}

        <NetNote col="participants" event={activeEvent} />
        {/* Main content: list */}
        <div className="space-y-3">
          <div className="flex gap-2 flex-wrap">
            {[
              { label: "All", color: "text-white border-gray-600" },
              { label: "Active", color: "text-emerald-400 border-emerald-700" },
              ...(inOut ? [{ label: "In station", color: "text-emerald-300 border-emerald-700" }] : []),
              { label: "DNS", color: "text-amber-400 border-amber-700" },
              { label: "DNF", color: "text-red-400 border-red-700" },
              { label: "Completed", color: "text-cyan-300 border-cyan-600" },
            ].map(({ label, color }) => (
              <button key={label} onClick={() => setStatusFilter(label === statusFilter && label !== "All" ? "All" : label)}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold border transition-all ${
                  statusFilter === label
                    ? `${color} bg-gray-800`
                    : "text-gray-500 border-gray-800 hover:border-gray-600 hover:text-gray-300"
                }`}>
                {label}
                {label !== "All" && (
                  <span className="ml-1.5 text-gray-600 font-normal">
                    {label === "In station" ? stats.inStation : label === "Active" ? stats.active : label === "DNS" ? stats.dns : label === "DNF" ? stats.dnf : label === "Completed" ? stats.completed : 0}
                  </span>
                )}
              </button>
            ))}
            {races.length > 1 && (
              <select aria-label="Filter by race" value={raceFilter} onChange={e => setRaceFilter(e.target.value)}
                className="ml-auto bg-gray-800 border border-gray-700 rounded-lg px-3 py-1.5 text-xs text-gray-200 focus:outline-none">
                <option value="">All races</option>
                {races.map(r => <option key={r.id} value={r.id}>{r.name}</option>)}
                <option value="none">No race</option>
              </select>
            )}
          </div>
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-gray-500" />
            <input value={search} onChange={e => setSearch(e.target.value)}
              placeholder="Search bib # or name..."
              className="w-full bg-gray-900 border border-gray-800 rounded-lg pl-9 pr-4 py-2.5 text-sm text-white placeholder-gray-500 focus:outline-none focus:border-cyan-500/50" />
          </div>
          <BibList
            participants={filtered}
            stops={stops}
            races={races}
            loading={loading}
            onSelect={(p) => { if (!isNetRow(p.id)) handleSelectParticipant(participants.find(x => x.id === p.id) || p); }}
            selectedId={selectedParticipant?.id}
            tz={tz}
          />
        </div>

        {selectedParticipant && (
          <BibParticipantDetail
            participant={participants.find(p => p.id === selectedParticipant.id) || selectedParticipant}
            event={activeEvent}
            stops={stops}
            updates={updates}
            stations={stations}
            races={races}
            onClose={() => setSelectedParticipant(null)}
            onRefresh={() => load(true)}
            onDelete={handleDeleteParticipant}
            tz={tz}
          />
        )}
      </div>

      {showImport && (
        <BibImportModal
          eventId={activeEventId}
          races={races}
          onClose={() => setShowImport(false)}
          onImported={load}
        />
      )}
      {showAdd && (
        <BibAddModal
          eventId={activeEventId}
          races={races}
          onClose={() => setShowAdd(false)}
          onSaved={load}
        />
      )}
    </div>
  );
}