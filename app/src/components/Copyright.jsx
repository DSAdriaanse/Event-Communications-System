import { COPYRIGHT } from "@/lib/copyright";

/** The line at the bottom of every page. */
export default function Copyright({ className = "" }) {
  return <footer className={`text-center text-[10px] leading-4 text-gray-500 px-2 py-1.5 ${className}`}>{COPYRIGHT}</footer>;
}
