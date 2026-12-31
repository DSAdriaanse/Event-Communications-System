#!/usr/bin/env node
// Pages under a steady stream of changes (app/src/lib/steady.js). No server needed.
import { steady } from "../../app/src/lib/steady.js";
let failed = 0;
const check = (ok, what, got) => { console.log((ok ? "PASS " : "FAIL ") + what + (ok ? "" : ` ${JSON.stringify(got)}`)); if (!ok) failed++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
let n = 0; const one = steady(() => { n++; }, 40, 200);
for (let i = 0; i < 5; i++) one(); await wait(100);
check(n === 1, "a burst: once", n);
n = 0; for (let i = 0; i < 60; i++) { one(); await wait(10); } await wait(100);
check(n >= 3 && n <= 6, "changes that never pause: still every now and then", n);
let open = 0, most = 0, runs = 0; const slow = steady(async () => { open++; runs++; most = Math.max(most, open); await wait(80); open--; }, 5, 20);
for (let i = 0; i < 30; i++) { slow(); await wait(10); } await wait(250);
const before = runs; check(most === 1 && runs > 1, "never two at once", [most, runs]);
await wait(150); check(runs === before, "and quiet afterwards");
n = 0; one(); one.stop(); one(); await wait(100); check(n === 0, "stopped");
let k = 0; const bad = steady(() => { k++; throw new Error("no connection"); }, 5, 20); bad(); await wait(40); bad(); await wait(40); check(k === 2, "goes on after an error", k);
console.log(failed ? `${failed} FAILED` : "ALL PASSED");
process.exit(failed ? 1 : 0);
