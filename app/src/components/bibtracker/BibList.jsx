import Waiting from "@/components/Waiting";
import { FromNet } from "@/components/NetNote";
import RaceTag from "@/components/RaceTag";
import { formatEventTime } from "@/lib/eventTime";

const STATUS_STYLE = {
  Active: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
  DNS: "bg-amber-500/10 text-amber-400 border-amber-500/20",
  DNF: "bg-red-500/10 text-red-400 border-red-500/20",
  Completed: "bg-cyan-500/10 text-cyan-400 border-cyan-500/20",
  Withdrawn: "bg-gray-500/10 text-gray-400 border-gray-500/20",
};

export default function BibList({ participants, stops = [], races = [], loading, onSelect, selectedId, tz = "America/Phoenix" }) {
  if (loading) return <div className="text-center text-gray-600 py-12">Loading...</div>;
  if (participants.length === 0) return (
    <div className="text-center text-gray-600 py-12">
      <p>No participants found.</p>
      <p className="text-xs mt-1">Import a CSV or add participants manually.</p>
    </div>
  );

  return (
    <div className="bg-gray-900 border border-gray-800 rounded-xl overflow-hidden">
      {/* Header */}
      <div className="hidden md:grid grid-cols-5 gap-3 px-4 py-2.5 border-b border-gray-800 text-xs font-medium uppercase tracking-wider text-gray-500">
        <span>Bib #</span>
        <span className="col-span-2">Name</span>
        <span>Status</span>
        <span>Last Seen</span>
      </div>
      <div className="divide-y divide-gray-800/50 max-h-[50vh] overflow-y-auto">
        {participants.map(p => {
          const stop = stops.find(x => x.id === p.current_stop_id);
          const mile = stop?.station_id === p.current_location_station_id ? stop?.mile : undefined;   // not when the last entry did not fit the course
          return (
            <div
              key={p.id}
              onClick={() => onSelect(p)}
              className={`flex flex-wrap gap-x-3 gap-y-1.5 md:grid md:grid-cols-5 md:gap-3 px-4 py-3 cursor-pointer transition-colors items-center ${
                selectedId === p.id ? "bg-cyan-500/10 border-l-2 border-cyan-500" : "hover:bg-gray-800/60"
              }`}
            >
              <span className="text-cyan-400 font-mono font-bold text-sm flex items-center gap-2 flex-wrap">{p.bib_number}<RaceTag race={races.find(r => r.id === p.race_id)} races={races} /></span>
              <span className="col-span-2 flex-1 min-w-0 text-white text-sm truncate">{p.runner_name}</span>
              <span className="basis-full h-0 md:hidden" />
              <span>
                <span className={`inline-block px-2 py-0.5 rounded-full text-xs border ${STATUS_STYLE[p.status] || "bg-gray-700 text-gray-300"}`}>
                  {p.status || "Active"}
                </span>
              </span>
              <span className="flex flex-wrap gap-x-2 md:block text-xs text-gray-500">
                {p.current_location_name
                  ? <span className="text-gray-400">{["In", "Out"].includes(p.last_sighting_type) && <b className={p.last_sighting_type === "In" ? "text-emerald-400" : "text-blue-400"}>{p.last_sighting_type} </b>}{p.current_location_name}{mile !== undefined && ` · mi ${mile}`}</span>
                  : <span className="italic text-gray-700">—</span>
                }
                {p.last_update_date && (
                  <div className="text-gray-600 md:mt-0.5">
                    {formatEventTime(p.last_update_date, tz, false)}
                  </div>
                )}
                <FromNet row={p} tz={tz} /><Waiting row={p} />
              </span>
            </div>
          );
        })}
      </div>
    </div>
  );
}