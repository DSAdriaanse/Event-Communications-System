import { Radio } from "lucide-react";
import { useSite } from "@/lib/site";

/** The logo in a square, or the radio sign when none is set. box: classes for the square, icon: for the sign in it. */
export default function Logo({ box = "w-8 h-8 rounded-lg", icon = "w-4 h-4", className = "" }) {
  const { logo } = useSite().branding;
  if (logo) return <img src={logo} alt="" data-logo className={`${box} object-contain flex-shrink-0 ${className}`} />;
  return <div className={`${box} bg-cyan-500/20 flex items-center justify-center flex-shrink-0 ${className}`}><Radio className={`${icon} text-cyan-400`} /></div>;
}

/** The short name, or with full the whole name of the system. */
export function BrandName({ full, className }) {
  const b = useSite().branding;
  return <p className={className}>{full ? `${b.short} ${b.app}`.trim() : b.short || b.app_short}</p>;
}
