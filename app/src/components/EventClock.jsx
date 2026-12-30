import { useEffect, useState } from "react";
import { minutesOff, now, startClock } from "@/lib/clock";
import { getTzAbbr } from "@/lib/eventTime";

/** 24-hour clock in the event's time zone, on the server's time. */
export default function EventClock({ tz = "America/Phoenix", seconds = true, className = "" }) {
  const [time, setTime] = useState(now);
  useEffect(() => {
    startClock();
    let t = null;
    const tick = () => { const d = now(); setTime(d); t = setTimeout(tick, 1000 - d.getMilliseconds()); };
    tick();
    return () => clearTimeout(t);
  }, []);
  const text = time.toLocaleTimeString("en-US", { timeZone: tz, hour: "2-digit", minute: "2-digit", ...(seconds ? { second: "2-digit" } : {}), hourCycle: "h23" });
  const off = minutesOff();
  return (
    <time dateTime={time.toISOString()} data-clock className={`font-mono tabular-nums whitespace-nowrap ${className}`}
      title={off ? `Server time. This device's clock is ${Math.abs(off)} min ${off > 0 ? "fast" : "slow"}.` : "Server time"}>
      {text}{seconds && <span className="text-[0.7em] text-gray-500 ml-1">{getTzAbbr(tz, time)}</span>}
    </time>
  );
}
