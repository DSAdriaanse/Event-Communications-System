import { steady } from "@/lib/steady";
import { useSite } from "@/lib/site";
import { useEffect, useState, useCallback } from "react";
import { db } from "@/api/ecs";
import { Link } from "react-router-dom";
import { createPageUrl } from "@/utils";
import { useEvent } from "@/components/EventContext";
import { Radio, Users, MapPin, ClipboardList, MessageSquare, Zap, AlertTriangle } from "lucide-react";
import EventNumbers from "@/components/dashboard/EventNumbers";
import StationDetailModal from "@/components/dashboard/StationDetailModal";
import OperatorDetailModal from "@/components/dashboard/OperatorDetailModal";

const OP_STATUS_COLOR = { Available: "text-emerald-400", Assigned: "text-cyan-400", "En Route": "text-blue-400", "Off Duty": "text-gray-500", Standby: "text-amber-400" };
const OP_STATUS_DOT  = { Available: "bg-emerald-400", Assigned: "bg-cyan-400", "En Route": "bg-blue-400", "Off Duty": "bg-gray-600", Standby: "bg-amber-400" };
const ST_COLOR = { Active: "text-emerald-400", Standby: "text-amber-400", Closed: "text-gray-500", Requested: "text-blue-400" };
const ST_DOT   = { Active: "bg-emerald-400", Standby: "bg-amber-400", Closed: "bg-gray-500", Requested: "bg-blue-400" };

export default function Dashboard() {
  const brand = useSite().branding;
  const [operators, setOperators] = useState([]);
  const [stations, setStations] = useState([]);
  const [assignments, setAssignments] = useState([]);
  const [resourceRequests, setResourceRequests] = useState([]);
  const [messages, setMessages] = useState([]);
  const [msgCounts, setMsgCounts] = useState({ total: 0, emergency: 0 });
  const [loading, setLoading] = useState(true);
  const [selectedStation, setSelectedStation] = useState(null);
  const [selectedOperator, setSelectedOperator] = useState(null);
  const { activeEventId, activeEvent } = useEvent();

  const loadData = useCallback(async () => {
    const [ops, sts, asgn, msgs, reqs, total, emergency] = await Promise.all([
      db.operators.filter({ event_id: activeEventId }),
      db.aideStations.filter({ event_id: activeEventId }),
      db.assignments.filter({ event_id: activeEventId }),
      db.eventLogs.filter({ event_id: activeEventId, type: "communication" }, "-created_date", 5),
      db.resourceRequests.filter({ event_id: activeEventId }),
      db.eventLogs.count({ event_id: activeEventId, type: "communication" }),
      // every Emergency nobody has acknowledged yet, however old
      db.eventLogs.count({ event_id: activeEventId, type: "communication", priority: "Emergency", acknowledged: false }),
    ]);
    setOperators(ops);
    setStations(sts);
    setAssignments(asgn);
    setResourceRequests(reqs);
    setMessages(msgs);
    setMsgCounts({ total, emergency });
    setLoading(false);
  }, [activeEventId]);

  useEffect(() => {
    if (!activeEventId) { setLoading(false); return; }
    setLoading(true);
    loadData();

    const debouncedLoad = steady(loadData, 1500, 6000);
    const unsubs = [
      db.operators.subscribe(debouncedLoad),
      db.aideStations.subscribe(debouncedLoad),
      db.assignments.subscribe(debouncedLoad),
      db.eventLogs.subscribe(debouncedLoad),
      db.resourceRequests.subscribe(debouncedLoad),
    ];
    return () => { unsubs.forEach(u => u()); debouncedLoad.stop(); };
  }, [activeEventId]);

  const activeStations = stations.filter(s => s.status === "Active").length;
  const assignedOps = operators.filter(o => o.status === "Assigned").length;
  const activeAssignments = assignments.filter(a => a.status === "Active").length;
  const emergencyMsgs = msgCounts.emergency;

  const stats = [
    { label: "Personnel", value: operators.length, sub: `${assignedOps} assigned`, icon: Users, color: "cyan", page: "Operators" },
    { label: "Stations", value: stations.length, sub: `${activeStations} active`, icon: Radio, color: "emerald", page: "AideStations" },
    { label: "Assignments", value: assignments.length, sub: `${activeAssignments} active`, icon: ClipboardList, color: "violet", page: "Assignments" },
    { label: "Messages", value: msgCounts.total, sub: emergencyMsgs > 0 ? `${emergencyMsgs} EMERGENCY not acknowledged` : "no open emergencies", icon: MessageSquare, color: emergencyMsgs > 0 ? "red" : "amber", page: "Communications" },
  ];

  const colorMap = {
    cyan: "bg-cyan-500/10 text-cyan-400 border-cyan-500/20",
    emerald: "bg-emerald-500/10 text-emerald-400 border-emerald-500/20",
    violet: "bg-violet-500/10 text-violet-400 border-violet-500/20",
    amber: "bg-amber-500/10 text-amber-400 border-amber-500/20",
    red: "bg-red-500/10 text-red-400 border-red-500/20",
  };

  const sortedOperators = [...operators].sort((a, b) => a.callsign.localeCompare(b.callsign));
  const sortedStations = [...stations].sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));

  const getStationOperatorStatus = (stationName) => {
    const ops = assignments.filter(a => a.station_name === stationName && (a.status === "Active" || a.status === "Scheduled"));
    if (ops.some(a => a.status === "Active")) return "active";
    if (ops.some(a => a.status === "Scheduled")) return "scheduled";
    return "none";
  };

  const getStationPendingRequests = (stationName) =>
    resourceRequests.filter(r => r.station_name === stationName && (r.status === "Pending" || r.status === "Approved" || r.status === "En Route"));

  return (
    <div className="min-h-screen bg-gray-950 p-6">
      <div className="max-w-6xl mx-auto space-y-8">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex-1 min-w-[11rem]">
            <h1 className="text-2xl font-bold text-white tracking-tight">Operations Dashboard</h1>
            <p className="text-gray-500 text-sm mt-1">{`${brand.short} ${brand.app}`.trim()}</p>
          </div>
          <div className="flex items-center gap-2 whitespace-nowrap px-3 py-1.5 bg-emerald-500/10 border border-emerald-500/20 rounded-full">
            <span className="w-2 h-2 bg-emerald-400 rounded-full animate-pulse" />
            <span className="text-xs text-emerald-400 font-medium">NET ACTIVE</span>
          </div>
        </div>

        {/* Stats */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          {stats.map(({ label, value, sub, icon: Icon, color, page }) => (
            <Link key={label} to={createPageUrl(page)} className={`rounded-xl border p-4 flex flex-col gap-3 transition-all hover:scale-[1.02] ${colorMap[color]}`}>
              <div className="flex items-center justify-between">
                <Icon className="w-5 h-5" />
                <span className="text-2xl font-bold text-white">{loading ? "—" : value}</span>
              </div>
              <div>
                <p className="text-sm font-semibold">{label}</p>
                <p className="text-xs opacity-70 mt-0.5">{loading ? "..." : sub}</p>
              </div>
            </Link>
          ))}
        </div>

        {activeEventId && <EventNumbers eventId={activeEventId} tz={activeEvent?.timezone || "America/Phoenix"} />}

        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-start">
          {/* Operator Status */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-white">Operator Status</h2>
              <Link to={createPageUrl("Operators")} className="text-xs text-cyan-400 hover:text-cyan-300">Manage →</Link>
            </div>
            {loading ? (
              <div className="space-y-2">{[0,1,2,3].map((i) => <div key={i} className="h-10 bg-gray-800 rounded-lg animate-pulse" />)}</div>
            ) : operators.length === 0 ? (
              <p className="text-gray-600 text-sm text-center py-8">No operators registered</p>
            ) : (
              <div className="space-y-1.5">
                {sortedOperators.map(op => (
                  <button
                    key={op.id}
                    onClick={() => setSelectedOperator(op)}
                    className="w-full flex items-center justify-between bg-gray-800 hover:bg-gray-700 rounded-lg px-3 py-2 transition-colors text-left"
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${OP_STATUS_DOT[op.status] || "bg-gray-500"}`} />
                      <span className="text-sm text-white font-bold font-mono">{op.callsign}</span>
                      <span className="text-xs text-gray-400 truncate sm:max-w-[160px]">{op.full_name}</span>
                    </div>
                    <span className={`text-xs font-medium flex-shrink-0 pl-2 ${OP_STATUS_COLOR[op.status] || "text-gray-400"}`}>{op.status}</span>
                  </button>
                ))}
              </div>
            )}
          </div>

          {/* Station Status */}
          <div className="bg-gray-900 border border-gray-800 rounded-xl p-5">
            <div className="flex items-center justify-between mb-4">
              <h2 className="text-sm font-semibold text-white">Station Status</h2>
              <Link to={createPageUrl("AideStations")} className="text-xs text-cyan-400 hover:text-cyan-300">Manage →</Link>
            </div>
            {loading ? (
              <div className="space-y-2">{[0,1,2,3].map((i) => <div key={i} className="h-10 bg-gray-800 rounded-lg animate-pulse" />)}</div>
            ) : stations.length === 0 ? (
              <p className="text-gray-600 text-sm text-center py-8">No stations configured</p>
            ) : (
              <div className="space-y-1.5">
                {sortedStations.map(st => {
                  const opStatus = getStationOperatorStatus(st.name);
                  const pending = getStationPendingRequests(st.name);
                  const opDot = opStatus === "active" ? "bg-emerald-400" : opStatus === "scheduled" ? "bg-amber-400" : "bg-red-500";
                  const opLabel = opStatus === "active" ? "Op ✓" : opStatus === "scheduled" ? "Sched" : "No Op";
                  const opLabelColor = opStatus === "active" ? "text-emerald-400" : opStatus === "scheduled" ? "text-amber-400" : "text-red-400";
                  return (
                    <button
                      key={st.id}
                      onClick={() => setSelectedStation(st)}
                      className="w-full flex items-center gap-2 bg-gray-800 hover:bg-gray-700 rounded-lg px-3 py-2 transition-colors text-left"
                    >
                      <span className={`w-2 h-2 rounded-full flex-shrink-0 ${ST_DOT[st.status] || "bg-gray-500"}`} />
                      <span className="text-sm text-white font-medium font-mono w-12 flex-shrink-0">{st.station_id}</span>
                      <span className="text-xs text-gray-400 truncate flex-1">{st.name}</span>
                      {/* Operator presence */}
                      <span className={`text-xs font-medium flex-shrink-0 ${opLabelColor}`}>{opLabel}</span>
                      {/* Resource requests */}
                      {pending.length > 0 ? (
                        <span className="flex-shrink-0 flex items-center gap-1 text-xs text-orange-400 font-medium">
                          <span className="w-3.5 h-3.5 rounded-full bg-orange-500 text-white text-[9px] font-bold flex items-center justify-center">!</span>
                          {pending.length}
                        </span>
                      ) : (
                        <span className="hidden sm:block w-8 flex-shrink-0" />
                      )}
                      <span className={`text-xs font-medium flex-shrink-0 ${ST_COLOR[st.status]}`}>{st.status}</span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Quick links */}
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
          {[
            { label: "Open Incident Map", page: "IncidentMap", IconComp: MapPin },
            { label: "Radio Frequencies", page: "Frequencies", IconComp: Zap },
            { label: "Send Message", page: "Communications", IconComp: MessageSquare },
          ].map(({ label, page, IconComp }) => (
            <Link key={page} to={createPageUrl(page)} className="flex items-center gap-3 bg-gray-900 hover:bg-gray-800 border border-gray-800 rounded-xl px-4 py-3 transition-all group">
              <IconComp className="w-4 h-4 text-cyan-400 group-hover:scale-110 transition-transform" />
              <span className="text-sm text-gray-300">{label}</span>
            </Link>
          ))}
        </div>
      </div>

      {/* Modals */}
      {selectedStation && (
        <StationDetailModal
          station={selectedStation}
          assignments={assignments}
          resourceRequests={resourceRequests}
          onClose={() => setSelectedStation(null)}
        />
      )}
      {selectedOperator && (
        <OperatorDetailModal
          operator={selectedOperator}
          assignments={assignments}
          onClose={() => setSelectedOperator(null)}
        />
      )}
    </div>
  );
}