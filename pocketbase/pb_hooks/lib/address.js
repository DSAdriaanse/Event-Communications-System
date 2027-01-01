// Where browsers on the local network find this server. A backup server tells the main server, so net control gets a button to it there when
// the connection is gone. Read from /proc: the service may not run other programs, and needs no rights for this.

const PRIVATE = /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/;
const NOT_LAN = /^(lo|docker|br-|veth|virbr|tun|tap|wg|tailscale|zt|ppp)/;      // containers and VPNs
const MOST = 3;

const number = (ip) => ip.split(".").reduce((n, x) => n * 256 + Number(x), 0);
const fromHex = (h) => h.match(/../g).reverse().reduce((n, x) => n * 256 + parseInt(x, 16), 0);          // the kernel writes them backwards

/** Private addresses of this machine, the one towards the internet first. route and trie: /proc/net/route and /proc/net/fib_trie */
function addresses(route, trie) {
  const own = [], nets = [];
  let ip = "";
  trie.split("\n").forEach((l) => { const m = l.match(/\|-- (\d+\.\d+\.\d+\.\d+)/); if (m) ip = m[1]; else if (/\/32 host LOCAL/.test(l) && own.indexOf(ip) < 0) own.push(ip); });
  route.split("\n").slice(1).forEach((l) => { const f = l.trim().split(/\s+/); if (f.length > 7 && !NOT_LAN.test(f[0])) nets.push({ dev: f[0], to: fromHex(f[1]), mask: fromHex(f[7]), metric: Number(f[6]) }); });
  const out = nets.filter((n) => n.mask === 0).sort((a, b) => a.metric - b.metric).map((n) => n.dev);
  const rank = (n) => { const i = out.indexOf(n.dev); return i < 0 ? out.length : i; };
  return nets.filter((n) => n.mask !== 0).sort((a, b) => rank(a) - rank(b)).flatMap((n) => own.filter((a) => number(a) - (number(a) % (4294967296 - n.mask)) === n.to)).filter((a, i, l) => PRIVATE.test(a) && l.indexOf(a) === i).slice(0, MOST);
}

/** ["http://192.168.1.20:8091"]. The installer's settings say on which address and port ECS listens; on 127.0.0.1 there is an Nginx in front of it on port 80. */
function urls() {
  const http = ($os.args.join(" ").match(/--http[= ](\S+):(\d+)/) || []), listen = $os.getenv("PW_LISTEN") || http[1] || "", port = $os.getenv("PW_PORT") || http[2] || "";
  const at = (ip) => `http://${ip}${/^(127\.|localhost)/.test(listen) || !port || port === "80" ? "" : `:${port}`}`;
  if (PRIVATE.test(listen)) return [at(listen)];
  try { return addresses(toString($os.readFile("/proc/net/route")), toString($os.readFile("/proc/net/fib_trie"))).map(at); }
  catch (_) { return []; }                                           // not Linux
}

module.exports = { addresses, urls };
