// Which local address a backup server reports (pb_hooks/lib/address.js)
import { createRequire } from "node:module";
const { addresses } = createRequire(import.meta.url)("../pb_hooks/lib/address.js");
let failed = 0;
const is = (what, got, want) => { const ok = JSON.stringify(got) === JSON.stringify(want); if (!ok) failed++; console.log(`${ok ? "ok  " : "FAIL"} ${what}${ok ? "" : ` ${JSON.stringify(got)}`}`); };
const hex = (ip) => ip.split(".").reverse().map((x) => Number(x).toString(16).padStart(2, "0")).join("").toUpperCase();
const route = (...rows) => ["Iface\tDestination\tGateway \tFlags\tRefCnt\tUse\tMetric\tMask\t\tMTU\tWindow\tIRTT", ...rows.map(([dev, to, mask, metric = 0]) => `${dev}\t${hex(to)}\t00000000\t0003\t0\t0\t${metric}\t${hex(mask)}\t0\t0\t0  `), ""].join("\n");
const trie = (...ips) => `Main:\n  +-- 0.0.0.0/0 3 0 5\n${["127.0.0.1", ...ips].map((ip) => `           |-- ${ip.replace(/\d+$/, "0")}\n              /24 link UNICAST\n           |-- ${ip}\n              /32 host LOCAL\n           |-- ${ip.replace(/\d+$/, "255")}\n              /32 link BROADCAST`).join("\n")}\n`;
const ALL = "0.0.0.0", C = "255.255.255.0";
is("a Pi on one network", addresses(route(["eth0", ALL, ALL], ["eth0", "192.168.1.0", C]), trie("192.168.1.20")), ["192.168.1.20"]);
is("internet by a hotspot, and the local network: both, the one with the internet first", addresses(route(["eth0", "10.0.0.0", C], ["usb0", ALL, ALL], ["usb0", "192.168.8.0", C]), trie("10.0.0.5", "192.168.8.100")), ["192.168.8.100", "10.0.0.5"]);
is("cable and Wi-Fi on the same network: by the order that the system uses", addresses(route(["wlan0", ALL, ALL, 600], ["eth0", ALL, ALL, 100], ["eth0", "192.168.1.0", C], ["wlan0", "192.168.2.0", C]), trie("192.168.1.20", "192.168.2.21")), ["192.168.1.20", "192.168.2.21"]);
is("no way to the internet at all", addresses(route(["eth0", "192.168.1.0", C]), trie("192.168.1.20")), ["192.168.1.20"]);
is("not those of containers and a VPN", addresses(route(["eth0", ALL, ALL], ["eth0", "192.168.1.0", C], ["docker0", "172.17.0.0", "255.255.0.0"], ["wg0", "10.8.0.0", C]), trie("192.168.1.20", "172.17.0.1", "10.8.0.2")), ["192.168.1.20"]);
is("not a public one", addresses(route(["eth0", ALL, ALL], ["eth0", "203.0.113.0", C]), trie("203.0.113.9")), []);
is("a wider network", addresses(route(["eth0", ALL, ALL], ["eth0", "172.16.0.0", "255.240.0.0"]), trie("172.20.3.4")), ["172.20.3.4"]);
is("nothing to read", addresses("", ""), []);
console.log(failed ? `${failed} FAILED` : "ALL PASSED"); process.exit(failed ? 1 : 0);
