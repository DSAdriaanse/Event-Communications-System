// Which alerts this device wants. Kept on the device: "auto" follows the net control assignment.
import { useEffect, useState } from "react";

const MODE = "ecs_nco_alerts", SOUND = "ecs_nco_sound", CHANGED = "ecs-nco-alerts";
const get = (k, d) => { try { return localStorage.getItem(k) || d; } catch { return d; } };
const read = () => ({ mode: get(MODE, "auto"), sound: get(SOUND, "on") === "on" });

export function setAlertPrefs({ mode, sound }) {
  if (mode) localStorage.setItem(MODE, mode);
  if (sound !== undefined) localStorage.setItem(SOUND, sound ? "on" : "off");
  window.dispatchEvent(new Event(CHANGED));
}

export function useAlertPrefs() {
  const [v, setV] = useState(read);
  useEffect(() => { const f = () => setV(read()); window.addEventListener(CHANGED, f); window.addEventListener("storage", f); return () => { window.removeEventListener(CHANGED, f); window.removeEventListener("storage", f); }; }, []);
  return v;
}

let audio = null;
/** Two short tones, three when it is urgent. Browsers stay silent until somebody has clicked on the page. */
export function chime(urgent) {
  try {
    audio ||= new (window.AudioContext || window.webkitAudioContext)();
    audio.resume?.();
    (urgent ? [880, 880, 1175] : [660, 880]).forEach((hz, i) => {
      const o = audio.createOscillator(), g = audio.createGain(), at = audio.currentTime + i * 0.22;
      o.frequency.value = hz; o.connect(g); g.connect(audio.destination);
      g.gain.setValueAtTime(0.0001, at); g.gain.exponentialRampToValueAtTime(0.25, at + 0.02); g.gain.exponentialRampToValueAtTime(0.0001, at + 0.2);
      o.start(at); o.stop(at + 0.21);
    });
  } catch { /* no sound on this device */ }
}

// "Test" on the NCO Task Assistant: the card is drawn by the alerts themselves, so it proves that they work on this device
const TEST = "ecs-nco-test";
export const testAlert = () => window.dispatchEvent(new Event(TEST));
export const onTestAlert = (fn) => { window.addEventListener(TEST, fn); return () => window.removeEventListener(TEST, fn); };
